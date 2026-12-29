import * as THREE from "three";
import type { Vec3 } from "../../../character/pose";
import { marshKind, MARSH_STEPS } from "../../../fx/props/kamp-fire";
import { FIRE_STOCK } from "../../../station/kamp/fire-stock";
import { align, toFace, type Aim, type Grip } from "../../face";
import { blend, type Frame, type Held } from "../../frame";
import { smooth } from "../../sequence";
import { restHand } from "../bar/common";
import { body, clamp01 } from "../kit";
import { lookTo } from "../private/util";
import type { FxState, MoveDef, Spot } from "../types";
import { CHEST_LID, heldPose, kneeling, lidHand, mixPose, onPose, poseBy, poseOf, KNEEL, type Pose } from "./chest";
import { CLOSE, FIRE_TIDY, chestLight, chestTidy, closeFrame as closeChest, closeLidAt, fireLegs, fireOf, fireSpan, fireState, fireTidy, lidAt, type FireState } from "./fire";
import { D, mix3, reach } from "./geo";
import { SEAT, chairSit, lapLeft, lowered } from "./seat";
import { spanOf, tripMove, type CutFrom, type Leg, type TripCtx, type TripDef, type Walk } from "./trip";

// Marshmallows by the fire (the owner's decision of 29 Dec). At the supply chest the engram takes a telescopic
// toasting fork in the right hand and the bag of marshmallows in the left, shuts the lid, walks to a chair at the
// fire and sits, the bag on its lap. From the bag the left hand takes a marshmallow and pushes it onto the fork's
// prongs; the fork telescopes out over the flames, turning slowly while the marshmallow toasts white to golden to
// brown; it comes back in, short, and the engram eats the marshmallow off the prongs; then the next one from the bag.
// When it has had enough it takes up the bag, gets up, walks back and puts the fork and the bag back in the chest.
// When the fire is out it lights it first (`.light`, anim/kits/kamp/fire.ts).

export const KAMP_MARSHMALLOW = "kamp_marshmallow";

const F = FIRE_STOCK.fork;
const S = FIRE_STOCK.marsh.s;
const B = FIRE_STOCK.bag;

export const MARSH = {
  // At the chest: the fork and the bag off the tray, up; the lid shut with the fork hand; up off the knee.
  pick: { fork: [0, 1.0], bag: [0.9, 1.9], lift: [1.9, 2.8], dur: 2.8 },
  close: { reach: [0, 0.8], down: [0.8, 1.6], off: [1.6, 2.1], up: [1.8, 2.6], dur: 2.6 },
  walk: 7,
  sit: SEAT.sit + 0.8,
  // The loop, seconds: out over the flames, toasting, back in, eaten, the next one from the bag.
  loop: 14,
  extend: [0, 1.2],
  toast: [1.2, 7.6],
  steps: [2.6, 4.0, 5.4, 6.8],
  back: [7.6, 8.8],
  toMouth: [8.8, 9.5],
  bite: 9.75,
  away: [9.9, 10.5],
  skewer: [10.4, 13.6],
  // Getting up: the bag taken up off the lap, then the shared sit backwards.
  bagUp: 0.9,
  // Putting away at the chest: kneel, the lid up with the fork hand, the fork and the bag on the tray, the lid shut.
  stow: { kneel: [0, 1.0], lid: [0.6, 1.8], fork: [2.1, 3.5], bag: [3.4, 4.4], shut: [4.4, 6.1], up: [6.0, 6.8], dur: 6.8 },
  // Eaten in a hurry on a cut: to the mouth, bitten, gone.
  gulp: 1.6,
  // Where it is toasted: from the pit's centre toward the chair, over the side tongues' tips.
  over: 0.27,
  height: 0.8,
};

const M = MARSH;

type Band = readonly number[];

function inBand(t: number, b: Band): number {
  return clamp01((t - b[0]) / (b[1] - b[0]));
}

function cross(t: number, mid: number, w = 0.2): number {
  return clamp01((t - (mid - w / 2)) / w);
}

// ---- the fork --------------------------------------------------------------------------------------------------

// The fork as one piece: its origin at the grip's butt, along its own +y; the rod telescopes out to `rod` metres.
export type Fork = { pose: Pose; rod: number };

const GRIP_AT: Vec3 = [0, F.grip * 0.5, 0];
const ROD_AT = F.grip - 0.004;
const MARSH_ON = 0.03;

function tipOf(rod: number): number {
  return ROD_AT + rod;
}

// The marshmallow's middle on the prongs, in the fork's frame.
function marshMid(rod: number): Vec3 {
  return [0, tipOf(rod) + MARSH_ON + S / 2, 0];
}

const Y = new THREE.Vector3(0, 1, 0);

function quatAlong(dir: THREE.Vector3, side: THREE.Vector3, roll = 0): THREE.Quaternion {
  const q = align([0, 1, 0], [1, 0, 0], dir.clone().normalize(), side.clone().normalize());
  return q.multiply(new THREE.Quaternion().setFromAxisAngle(Y, roll));
}

function forkHeld(fk: Fork, hand: "R" | null, heading: number, opacity = 1): Held[] {
  const q = fk.pose.quat;
  const at = (y: number): Pose => ({ at: onPose(fk.pose, [0, y, 0]), quat: q });
  return [
    heldPose("kamp.fork.grip", hand, fk.pose, heading, opacity),
    heldPose("kamp.fork.rod", hand, at(ROD_AT), heading, opacity, { stretch: fk.rod }),
    heldPose("kamp.fork.tip", hand, at(tipOf(fk.rod)), heading, opacity),
  ];
}

function marshOnFork(fk: Fork, toast: number, heading: number, opacity = 1): Held[] {
  const at = onPose(fk.pose, [0, tipOf(fk.rod) + MARSH_ON, 0]);
  return toastKinds(toast, opacity).map(([kind, o]) => ({ ...heldPose(kind, null, { at, quat: fk.pose.quat }, heading, o) }));
}

// The toast's kinds at a toast level (0..1, in quarters), crossfaded between neighbours.
function toastKinds(toast: number, opacity: number): [string, number][] {
  const x = clamp01(toast) * MARSH_STEPS;
  const a = Math.floor(x);
  const k = x - a;
  const out: [string, number][] = [];
  if (1 - k > 0.001) out.push([marshKind(a / MARSH_STEPS), (1 - k) * opacity]);
  if (k > 0.001 && a < MARSH_STEPS) out.push([marshKind((a + 1) / MARSH_STEPS), k * opacity]);
  return out.filter(([, o]) => o > 0.001);
}

function mixFork(a: Fork, b: Fork, k: number): Fork {
  const q = smooth(clamp01(k));
  // Mixed about the hand's grip, so the hand never slides along it.
  const ga = onPose(a.pose, GRIP_AT);
  const gb = onPose(b.pose, GRIP_AT);
  const quat = a.pose.quat.clone().slerp(b.pose.quat, q);
  return { pose: poseBy(mix3(ga, gb, q), GRIP_AT, quat), rod: a.rod + (b.rod - a.rod) * q };
}

function side(f: Frame): THREE.Vector3 {
  return new THREE.Vector3(Math.cos(f.heading), 0, -Math.sin(f.heading));
}

// Held up in the right hand while standing or walking, short, its tip up and ahead.
function carried(f: Frame): Fork {
  const hand = body(f, [-0.2, 0.92 + (f.body.hips[1] ?? 0) * 0.72, 0.26]);
  const dir = new THREE.Vector3(Math.sin(f.heading) * 0.55, 0.83, Math.cos(f.heading) * 0.55);
  return { pose: poseBy(hand, GRIP_AT, quatAlong(dir, side(f))), rod: F.short };
}

// Seated: ready (short, its tip up and to the left over the lap, where the left hand skewers a marshmallow on it).
function ready(f: Frame): Fork {
  const hand = body(f, [-0.2, D.chair.seat + 0.2, 0.3]);
  const fwd = new THREE.Vector3(Math.sin(f.heading), 0, Math.cos(f.heading));
  const dir = fwd.clone().multiplyScalar(0.4).add(side(f).multiplyScalar(0.55)).add(new THREE.Vector3(0, 0.75, 0));
  return { pose: poseBy(hand, GRIP_AT, quatAlong(dir, side(f))), rod: F.short };
}

// Out over the flames: the hand a little up and ahead, the fork drawn out to reach `over` from the pit's centre.
function toasting(f: Frame, fire: Vec3, roll: number): Fork {
  const hand = body(f, [-0.19, D.chair.seat + 0.22, 0.38]);
  const target = new THREE.Vector3(fire[0], M.height, fire[2]);
  const dx = hand[0] - fire[0];
  const dz = hand[2] - fire[2];
  const n = Math.hypot(dx, dz) || 1;
  target.x += (dx / n) * M.over;
  target.z += (dz / n) * M.over;
  const dir = target.clone().sub(new THREE.Vector3(...hand));
  // From the hand's grip to the marshmallow's middle is the rod plus the fixed lengths either side of it.
  const rod = Math.min(F.long, Math.max(F.short, dir.length() - (marshMid(0)[1] - GRIP_AT[1])));
  return { pose: poseBy(hand, GRIP_AT, quatAlong(dir, side(f), roll)), rod };
}

// At the mouth: short, the marshmallow's far face at the lips, the fork rising to them from below.
const EAT_AIM: Aim = { point: "mouth", axis: [0, 0.42, -0.91], up: [-1, 0, 0], shift: [0, 0, 0.004] };

function eating(f: Frame, near = 0): Fork {
  const g: Grip = { tip: [0, tipOf(F.short) + MARSH_ON + S, 0], axis: [0, 1, 0], up: [1, 0, 0], grip: GRIP_AT };
  const aim = near ? { ...EAT_AIM, shift: [0, -0.02 * near, 0.03 * near] as Vec3 } : EAT_AIM;
  const h = toFace(f, g, aim);
  return { pose: { at: h.at, quat: h.quat }, rod: F.short };
}

// ---- the bag ---------------------------------------------------------------------------------------------------

const BAG_GRIP: Vec3 = [0, B.h - 0.015, 0];

// Carried in the left hand at its side, a little up and ahead of where the hand rests.
function bagCarried(f: Frame): Pose {
  const r = restHand(f, "L");
  const c = Math.cos(f.heading);
  const s = Math.sin(f.heading);
  const fwd = 0.07;
  const hand: Vec3 = [r[0] + fwd * s, r[1] + 0.05, r[2] + fwd * c];
  void c;
  return poseBy(hand, BAG_GRIP, new THREE.Quaternion().setFromAxisAngle(Y, f.heading));
}

// On the lap, on the left thigh.
function bagOnLap(f: Frame): Pose {
  return { at: body(f, [0.13, D.chair.seat + 0.135, 0.25]), quat: new THREE.Quaternion().setFromAxisAngle(Y, f.heading) };
}

// ---- seated ----------------------------------------------------------------------------------------------------

function fireCentre(chair: Spot): Vec3 {
  return fireOf(chair).model(0, 0, 0);
}

// The toast at loop time `t`: white until it is out over the flames, browning by steps, eaten at the bite.
function toastAt(t: number): number {
  let n = 0;
  for (const s of M.steps) n += cross(t, s, 0.3);
  return n / MARSH_STEPS;
}

// The fork through the loop (and the skewering that precedes the first one).
function forkAt(f: Frame, fire: Vec3, t: number): Fork {
  const roll = (t < M.toast[0] ? 0 : Math.min(t, M.toast[1]) - M.toast[0]) * 0.9;
  if (t < M.extend[1]) return mixFork(ready(f), toasting(f, fire, 0), inBand(t, M.extend));
  if (t < M.toast[1]) {
    const fk = toasting(f, fire, roll);
    const bob = 0.012 * Math.sin(t * 1.7);
    fk.pose.at = [fk.pose.at[0], fk.pose.at[1] + bob, fk.pose.at[2]];
    return fk;
  }
  if (t < M.back[1]) return mixFork(toasting(f, fire, roll), eating(f, 1), inBand(t, M.back));
  if (t < M.toMouth[1]) return mixFork(eating(f, 1), eating(f), inBand(t, M.toMouth));
  if (t < M.away[0]) return eating(f);
  return mixFork(eating(f), ready(f), inBand(t, M.away));
}

// The left hand's skewering, `k` 0..1 of M.skewer: into the bag on the lap, a marshmallow out, to the fork's tip,
// pushed onto the prongs, back to the lap. The marshmallow in the hand, then on the fork.
const SKEW = { into: [0, 0.22], out: [0.22, 0.4], to: [0.4, 0.66], push: [0.66, 0.8], back: [0.8, 1] };

function skewering(f: Frame, fk: Fork, k: number): { hand: Vec3; w: number; inHand: Held | null; onFork: number } {
  const bag = bagOnLap(f);
  const rest = lapLeft(f, 1);
  const mouth = onPose(bag, [0, B.h + 0.004, 0]);
  const deep = onPose(bag, [0.01, B.h - S * 0.4, 0.005]);
  const up = onPose(bag, [0.01, B.h + 0.09, 0.005]);
  const tipOut = onPose(fk.pose, [0, tipOf(fk.rod) + MARSH_ON + S * 0.5 + 0.07, 0]);
  const tipOn = onPose(fk.pose, marshMid(fk.rod));
  const pinch: Vec3 = [0, S / 2, 0];
  const q = (b: number[]) => clamp01((k - b[0]) / (b[1] - b[0]));
  let hand: Vec3;
  let w = 1;
  if (k < SKEW.into[1]) {
    const a = q(SKEW.into);
    hand = a < 0.6 ? mix3(rest, mouth, smooth(a / 0.6), 0.04) : mix3(mouth, deep, smooth((a - 0.6) / 0.4));
  } else if (k < SKEW.out[1]) hand = mix3(deep, up, smooth(q(SKEW.out)));
  else if (k < SKEW.to[1]) hand = mix3(up, tipOut, smooth(q(SKEW.to)), 0.03);
  else if (k < SKEW.push[1]) hand = mix3(tipOut, tipOn, smooth(q(SKEW.push)));
  else {
    hand = mix3(tipOn, rest, smooth(q(SKEW.back)), 0.03);
    w = 1;
  }
  const taken = SKEW.into[0] + 0.9 * (SKEW.into[1] - SKEW.into[0]);
  const pushed = SKEW.push[1] - 0.02;
  // In the hand: upright in the bag, turning to the fork's line as it comes to it.
  const turn = smooth(clamp01((k - SKEW.out[1]) / (SKEW.push[0] - SKEW.out[1])));
  const quat = bag.quat.clone().slerp(fk.pose.quat, turn);
  // Out of the bag's mouth from inside it, so it fades in where the bag hides it.
  const appear = clamp01((k - taken) / 0.06);
  const inHand = k >= taken && k < pushed ? heldPose(marshKind(0), "L", poseBy(hand, pinch, quat), f.heading, appear) : null;
  return { hand, w, inHand, onFork: k >= pushed ? 1 : 0 };
}

// The seated loop's frame (`skewerOnly`: the skewering before the first marshmallow, nothing on the fork yet).
function seatedFrame(chair: Spot, t: number, at: number, skewerOnly = false): Frame {
  const f = chairSit(chair, 1, at);
  const fire = fireCentre(chair);
  const fk = skewerOnly ? ready(f) : forkAt(f, fire, t);
  const held: Held[] = [...forkHeld(fk, "R", f.heading)];
  held.push(heldPose("kamp.bag", null, bagOnLap(f), f.heading));
  const R = onPose(fk.pose, GRIP_AT);
  reach(f, "R", R, 1);
  let L = lapLeft(f, 1);
  const sk = skewerOnly ? (t - 0) / (M.skewer[1] - M.skewer[0]) : (t - M.skewer[0]) / (M.skewer[1] - M.skewer[0]);
  const skewing = sk >= 0 && sk <= 1;
  if (!skewerOnly) {
    // The marshmallow on the fork from the loop's start to the bite, eaten at the lips.
    if (t < M.bite + 0.12) {
      const eaten = cross(t, M.bite, 0.24);
      held.push(...marshOnFork(fk, toastAt(t), f.heading, 1 - eaten));
    }
  }
  if (skewing) {
    const s = skewering(f, ready(f), sk);
    L = s.hand;
    if (s.inHand) held.push(s.inHand);
    if (s.onFork) held.push(...marshOnFork(ready(f), 0, f.heading));
  } else if (!skewerOnly && t >= M.skewer[1]) held.push(...marshOnFork(fk, 0, f.heading));
  reach(f, "L", L, 1);
  // Looking at the marshmallow: out over the fire, back at it to eat, down to the bag to take the next.
  const look = skewing ? onPose(bagOnLap(f), [0, B.h, 0]) : onPose(fk.pose, marshMid(fk.rod));
  lookTo(f, look, 0.6);
  f.held = held.filter((h) => h.opacity > 0.001);
  return f;
}

// ---- sitting down, getting up ------------------------------------------------------------------------------------

// Sitting down with the fork held up and the bag in the left hand; seated, the fork comes to the ready and the bag
// down onto the lap.
function bagAbove(f: Frame): Pose {
  const p = bagOnLap(f);
  return { at: [p.at[0], p.at[1] + 0.08, p.at[2]], quat: p.quat };
}

// Sitting down the bag comes in over the lap as the body lowers (clear of the chair's arm), and is set down on it.
function sitting(chair: Spot, lt: number, t: number): Frame {
  const k = clamp01(lt / SEAT.sit);
  const f = chairSit(chair, k, t);
  const settle = smooth(clamp01((lt - SEAT.sit) / (M.sit - SEAT.sit)));
  const fk = settle > 0 ? mixFork(carried(f), ready(f), settle) : carried(f);
  const inOver = smooth(clamp01((lowered(k) - 0.05) / 0.6));
  const held = mixPose(bagCarried(f), bagAbove(f), inOver, 0.03);
  const bag = settle > 0 ? mixPose(held, bagOnLap(f), settle) : held;
  reach(f, "R", onPose(fk.pose, GRIP_AT), 1);
  const letGo = smooth(clamp01((lt - M.sit + 0.35) / 0.35));
  reach(f, "L", mix3(onPose(bag, BAG_GRIP), lapLeft(f, 1), letGo), 1);
  f.held = [...forkHeld(fk, "R", f.heading), heldPose("kamp.bag", letGo > 0.5 ? null : "L", bag, f.heading)];
  return f;
}

// Getting up: the bag taken up off the lap and held over it while the body rises, then at the side.
function rising(chair: Spot, lt: number, t: number): Frame {
  const up = clamp01((lt - M.bagUp) / SEAT.sit);
  const f = chairSit(chair, 1 - up, t);
  const take = smooth(clamp01(lt / M.bagUp));
  const fk = mixFork(ready(f), carried(f), take);
  const lift = smooth(clamp01((lt - 0.35) / (M.bagUp - 0.35)));
  const out = 1 - smooth(clamp01((lowered(1 - up) - 0.05) / 0.6));
  const bag = mixPose(mixPose(bagOnLap(f), bagAbove(f), lift), bagCarried(f), out, 0.03);
  reach(f, "R", onPose(fk.pose, GRIP_AT), 1);
  const reachBag = smooth(clamp01(lt / 0.35));
  reach(f, "L", mix3(lapLeft(f, 1), onPose(bag, BAG_GRIP), reachBag), 1);
  f.held = [...forkHeld(fk, "R", f.heading), heldPose("kamp.bag", lt < 0.3 ? null : "L", bag, f.heading)];
  return f;
}

function walking(f: Frame): Frame {
  const fk = carried(f);
  const bag = bagCarried(f);
  reach(f, "R", onPose(fk.pose, GRIP_AT), 1);
  reach(f, "L", onPose(bag, BAG_GRIP), 1);
  f.held = [...forkHeld(fk, "R", f.heading), heldPose("kamp.bag", "L", bag, f.heading)];
  return f;
}

// ---- at the chest ------------------------------------------------------------------------------------------------

function stockFork(ch: Spot): Fork {
  return { pose: poseOf(ch, D.chest.forks[0]), rod: F.short };
}

function stockBag(ch: Spot): Pose {
  return poseOf(ch, D.chest.bag);
}

const BOW = 0.34;

function bump(t: number, up: Band, down: Band): number {
  return smooth(inBand(t, up)) - smooth(inBand(t, down));
}

// After the fire part, still kneeling at the chest with the lid open: the fork (right) and the bag (left) off the
// tray and up to the carry.
function pickFrame(ch: Spot, t: number): Frame {
  const P = M.pick;
  const bow = BOW * bump(t, [0, 0.5], [P.lift[0], P.lift[1]]);
  const f = kneeling(ch.stand, ch.look, 1, KNEEL.lean + bow, t);
  const rest = { R: restHand(f, "R"), L: restHand(f, "L") };
  const sf = stockFork(ch);
  const sb = stockBag(ch);
  const lift = inBand(t, P.lift);
  const fk = lift > 0 ? mixFork(sf, carried(f), lift) : sf;
  const bag = lift > 0 ? mixPose(sb, bagCarried(f), lift, 0.04) : sb;
  const grabF = P.fork[0] + 0.75 * (P.fork[1] - P.fork[0]);
  const grabB = P.bag[0] + 0.75 * (P.bag[1] - P.bag[0]);
  const kf = smooth(clamp01((t - P.fork[0]) / (0.7 * (P.fork[1] - P.fork[0]))));
  const kb = smooth(clamp01((t - P.bag[0]) / (0.7 * (P.bag[1] - P.bag[0]))));
  reach(f, "R", mix3(rest.R, onPose(fk.pose, GRIP_AT), kf, 0.04), kf);
  reach(f, "L", mix3(rest.L, onPose(bag, BAG_GRIP), kb, 0.04), kb);
  const held: Held[] = [];
  const of = cross(t, grabF, 0.15);
  const ob = cross(t, grabB, 0.15);
  if (of > 0) held.push(...forkHeld(fk, "R", f.heading, of));
  if (ob > 0) held.push(heldPose("kamp.bag", "L", bag, f.heading, ob));
  lookTo(f, onPose(sf.pose, [0, 0.2, 0]), 0.6);
  f.held = held;
  return f;
}

// The lid shut by the right hand, the fork in it standing up; then up off the knee.
function closeFrame(ch: Spot, t: number, lid0 = D.chest.open): Frame {
  const C = M.close;
  const over = 0.2 * bump(t, [0, 0.5], [C.down[0] + 0.3, C.off[1]]);
  const f = kneeling(ch.stand, ch.look, 1 - smooth(inBand(t, C.up)), KNEEL.lean + over, t);
  const lid = closeLid(lid0, t);
  const onLid = inBand(t, C.reach) - inBand(t, C.off);
  const carry = carried(f);
  const lidAt = lidHand(ch, CHEST_LID, lid);
  // The hand on the lid holds the fork by its grip, the fork stood up beside the hand.
  const fkOnLid: Fork = { pose: poseBy(lidAt, GRIP_AT, carry.pose.quat), rod: F.short };
  const fk = mixFork(carry, fkOnLid, onLid);
  reach(f, "R", onPose(fk.pose, GRIP_AT), 1);
  const bag = bagCarried(f);
  reach(f, "L", onPose(bag, BAG_GRIP), 1);
  f.held = [...forkHeld(fk, "R", f.heading), heldPose("kamp.bag", "L", bag, f.heading)];
  return f;
}

export function closeLid(lid0: number, t: number): number {
  return lid0 * (1 - smooth(inBand(t, M.close.down)));
}

// Back at the chest with the fork and the bag: down on the knee, the lid lifted with the fork hand, the fork and the
// bag laid on the tray, the lid shut, up.
export function stowFrame(ch: Spot, t: number): Frame {
  const W = M.stow;
  const down = t < W.up[0] ? smooth(inBand(t, W.kneel)) : 1 - smooth(inBand(t, W.up));
  const bow = BOW * bump(t, [W.fork[0] - 0.5, W.fork[0]], [W.bag[1], W.shut[0] + 0.4]) + 0.2 * bump(t, [W.lid[0], W.lid[0] + 0.4], [W.lid[1] - 0.2, W.fork[0]]) + 0.2 * bump(t, [W.shut[0], W.shut[0] + 0.4], [W.shut[0] + 0.9, W.shut[1]]);
  const f = kneeling(ch.stand, ch.look, down, KNEEL.lean + bow, t);
  const rest = { R: restHand(f, "R"), L: restHand(f, "L") };
  const lid = stowLid(t);
  const carry = carried(f);
  const sf = stockFork(ch);
  const sb = stockBag(ch);
  const held: Held[] = [];
  // The fork: lifting the lid in the hand, then down onto the tray (let go), the hand to the lid to shut it.
  // (Linear: mixFork eases it.)
  const onLid = inBand(t, [W.lid[0], W.lid[0] + 0.4]) - inBand(t, [W.lid[1] - 0.3, W.fork[0]]);
  const fkOnLid: Fork = { pose: poseBy(lidHand(ch, CHEST_LID, lid), GRIP_AT, carry.pose.quat), rod: F.short };
  const putF = W.fork[0] + 0.75 * (W.fork[1] - W.fork[0]);
  const putB = W.bag[0] + 0.75 * (W.bag[1] - W.bag[0]);
  let fk = mixFork(carry, fkOnLid, onLid);
  if (t >= W.fork[0]) fk = mixFork(carry, sf, Math.min(1, inBand(t, W.fork) / 0.75));
  const fo = 1 - cross(t, putF, 0.15);
  if (fo > 0.001) held.push(...forkHeld(fk, "R", f.heading, fo));
  let R: Vec3 = onPose(fk.pose, GRIP_AT);
  let wR = 1;
  if (t >= putF) {
    // Off the fork, to the lid for the shut.
    const toLid = smooth(clamp01((t - putF) / (W.shut[0] + 0.4 - putF)));
    const shutHand = lidHand(ch, CHEST_LID, lid);
    R = mix3(onPose(sf.pose, GRIP_AT), shutHand, toLid, 0.05);
    const off = smooth(clamp01((t - (W.shut[1] - 0.5)) / 0.5));
    R = mix3(R, rest.R, off);
    wR = 1 - off;
  }
  reach(f, "R", R, wR);
  // The bag: carried, onto the tray, let go; the hand to rest.
  const bag = t < W.bag[0] ? bagCarried(f) : mixPose(bagCarried(f), sb, Math.min(1, inBand(t, W.bag) / 0.75), 0.04);
  const bo = 1 - cross(t, putB, 0.15);
  if (bo > 0.001) held.push(heldPose("kamp.bag", "L", bag, f.heading, bo));
  const offL = smooth(clamp01((t - putB) / 0.9));
  reach(f, "L", mix3(onPose(bag, BAG_GRIP), rest.L, offL), 1 - offL);
  lookTo(f, onPose(sf.pose, [0, 0.2, 0]), 0.5);
  f.held = held;
  return f;
}

export function stowLid(t: number): number {
  const W = M.stow;
  const open = D.chest.open;
  if (t < W.lid[0]) return 0;
  if (t < W.shut[0]) return open * smooth(inBand(t, W.lid));
  return open * (1 - smooth(Math.min(1, inBand(t, W.shut) / 0.7)));
}

// ---- the move ----------------------------------------------------------------------------------------------------

export function marshDef(light: boolean): TripDef {
  const enter: Leg[] = [...fireLegs(light, 0)];
  const fireCount = enter.length;
  enter.push({ kind: "pick", at: 0, dur: M.pick.dur, frame: (c, lt) => pickFrame(c.spots[0], lt) });
  enter.push({ kind: "close", at: 0, dur: M.close.dur, frame: (c, lt) => closeFrame(c.spots[0], lt) });
  enter.push({ kind: "walk", from: 0, to: 1, budget: M.walk, carry: (_c, f) => walking(f) } as Walk);
  enter.push({ kind: "sit", at: 1, dur: M.sit, frame: (c, lt, t) => sitting(c.spots[1], lt, t) });
  enter.push({ kind: "skewer", at: 1, dur: M.skewer[1] - M.skewer[0], frame: (c, lt, t) => seatedFrame(c.spots[1], lt, t, true) });
  const exit: Leg[] = [
    { kind: "rise", at: 1, dur: M.bagUp + SEAT.sit, frame: (c, lt, t) => rising(c.spots[1], lt, t) },
    { kind: "walk", from: 1, to: 2, budget: M.walk, carry: (_c, f) => walking(f) } as Walk,
    { kind: "stow", at: 2, dur: M.stow.dur, frame: (c, lt) => stowFrame(c.spots[2], lt) },
  ];
  const id = light ? `${KAMP_MARSHMALLOW}.light` : KAMP_MARSHMALLOW;
  const legIndex = (kind: string) => enter.findIndex((l) => l.kind === kind);
  const fireAtCut = (c: TripCtx, from: CutFrom): FireState => fireState(light, spanOf(enter.slice(0, from.leg), c.walk) + from.lt);
  const seatedThen = (from: CutFrom) => from.phase === "loop" || (from.phase === "enter" && from.leg >= legIndex("sit")) || (from.phase === "exit" && from.leg === 0);
  return {
    id,
    item: "kamp_chair",
    held: "kamp.fork.grip",
    group: "idle_time",
    stops: ["kamp_chest", "kamp_chair", "kamp_chest"],
    enter,
    loop: M.loop,
    work: (c, t) => seatedFrame(c.spots[1], t, t),
    exit,
    cut: {
      riseDur: M.gulp + M.bagUp + SEAT.sit,
      rise: (c, from, q, t) => {
        if (!seatedThen(from)) return null;
        const lt = q * (M.gulp + M.bagUp + SEAT.sit);
        // Sitting down: it stands up again the way it sat. Getting up: it goes on getting up.
        if (from.phase === "enter" && from.leg === legIndex("sit")) return sitting(c.spots[1], Math.max(0, from.lt - lt), t);
        if (from.phase === "exit") return rising(c.spots[1], Math.min(M.bagUp + SEAT.sit, from.lt + lt), t);
        return cutRise(c.spots[1], from, lt, t);
      },
      carry: (_c, from, f) => (from.phase === "enter" && from.leg < legIndex("close") ? f : walking(f)),
      putDur: Math.max(M.stow.dur, FIRE_TIDY.total, M.close.dur, M.pick.dur * 1.4 + CLOSE.dur),
      here: (_c, from) => from.phase === "enter" && from.leg <= legIndex("close"),
      put: (c, from, lt, t) => {
        const ch = c.spots[0];
        // Stopped opening the lid (the fire already burning): it shuts it again.
        if (!light && from.phase === "enter" && from.leg < fireCount) return closeChest(ch, Math.min(CLOSE.dur, lt), lidAt(from.lt), from.info.from);
        if (from.phase === "enter" && from.leg < fireCount) return fireTidy({ ch, fp: fireOf(ch) }, fireAtCut(c, from), from.info.from, lt, t);
        if (from.phase === "enter" && from.leg === legIndex("pick")) return pickBack(ch, from.lt, lt);
        if (from.phase === "enter" && from.leg === legIndex("close")) {
          const f = closeFrame(ch, Math.min(M.close.dur, from.lt + lt));
          return f;
        }
        return stowFrame(c.spots[2], Math.min(lt, M.stow.dur));
      },
    },
  };
}

// A cut while seated: the marshmallow on the fork (if any) eaten at once, the one in the hand dropped back in the bag,
// then up as usual.
function cutRise(chair: Spot, from: CutFrom, lt: number, t: number): Frame {
  const loopT = from.phase === "loop" ? from.lt % M.loop : -1;
  const len = M.skewer[1] - M.skewer[0];
  const sk = from.phase === "loop" ? (loopT - M.skewer[0]) / len : from.lt / len;
  const pushed = sk >= SKEW.push[1] - 0.02;
  const g = M.gulp;
  if (lt >= g) {
    const f = rising(chair, lt - g, t);
    return f;
  }
  const k = lt / g;
  const base = from.phase === "loop" ? seatedFrame(chair, loopT, t) : seatedFrame(chair, from.lt, t, true);
  const f = chairSit(chair, 1, t);
  const fork0: Fork = from.phase === "loop" ? forkAt(f, fireCentre(chair), loopT) : ready(f);
  const first = from.phase === "loop" && loopT < M.bite;
  const onFork = first || pushed;
  const toast = first ? toastAt(loopT) : 0;
  const fk = mixFork(fork0, k < 0.6 ? eating(f) : ready(f), k < 0.6 ? k / 0.6 : 1) as Fork;
  const fkk = k < 0.6 ? fk : mixFork(eating(f), ready(f), (k - 0.6) / 0.4);
  reach(f, "R", onPose(fkk.pose, GRIP_AT), 1);
  const held: Held[] = [...forkHeld(fkk, "R", f.heading), heldPose("kamp.bag", null, bagOnLap(f), f.heading)];
  if (onFork) held.push(...marshOnFork(fkk, toast, f.heading, 1 - cross(k, 0.55, 0.15)));
  // A marshmallow in the left hand goes back into the bag.
  const inL = base.held.find((h) => h.hand === "L" && h.kind.startsWith("kamp.marsh"));
  const wasL = base.hands.L;
  let L = lapLeft(f, 1);
  if (inL && wasL) {
    const mouth = onPose(bagOnLap(f), [0, B.h - S * 0.4, 0]);
    const p0: Vec3 = [wasL.p[0], wasL.p[1] + (base.rootY ?? 0), wasL.p[2]];
    L = k < 0.5 ? mix3(p0, mouth, smooth(k / 0.5), 0.04) : mix3(mouth, lapLeft(f, 1), smooth((k - 0.5) / 0.5));
    const o = 1 - cross(k, 0.48, 0.1);
    if (o > 0.001) held.push({ ...inL, at: mix3(inL.at ?? mouth, onPose(bagOnLap(f), [0, B.h - S, 0]), smooth(Math.min(1, k / 0.5))), opacity: o });
  } else if (wasL) {
    const p0: Vec3 = [wasL.p[0], wasL.p[1] + (base.rootY ?? 0), wasL.p[2]];
    L = mix3(p0, lapLeft(f, 1), smooth(Math.min(1, k / 0.4)));
  }
  reach(f, "L", L, 1);
  f.held = held.filter((h) => h.opacity > 0.001);
  const out = lt < 0.3 && from.info.from ? blend(from.info.from, f, smooth(lt / 0.3)) : f;
  out.hands = f.hands;
  out.held = f.held;
  return out;
}

// A cut while taking the fork and the bag: what is in hand goes back on the tray (the take played back), then the lid
// is shut and the engram gets up (fire.ts closeFrame).
function pickBack(ch: Spot, stoppedAt: number, lt: number): Frame {
  const back = stoppedAt - lt * 1.4;
  if (back > 0) return pickFrame(ch, back);
  return closeChest(ch, Math.min(CLOSE.dur, lt - stoppedAt / 1.4));
}

export const MARSH_MOVES: MoveDef[] = [tripMove(marshDef(false)), tripMove(marshDef(true))];

export function marshOf(move: string | null | undefined): boolean | null {
  if (move === KAMP_MARSHMALLOW) return false;
  if (move === `${KAMP_MARSHMALLOW}.light`) return true;
  return null;
}

// The supply chest during a marshmallow play, for its fx: the lid, and the kindling, the matchbox, the fork and the
// bag on the tray (1 there).
export function marshChestShown(st: Pick<FxState, "move" | "phase" | "t" | "cut" | "stopped" | "walk">): { lid: number; kindling: number; box: number; fork: number; bag: number } | null {
  const light = marshOf(st.move);
  if (light === null || st.phase === "idle") return null;
  const def = marshDef(light);
  const fire = fireSpan(light);
  const P = M.pick;
  const grabF = P.fork[0] + 0.75 * (P.fork[1] - P.fork[0]);
  const grabB = P.bag[0] + 0.75 * (P.bag[1] - P.bag[0]);
  const atStock = { kindling: 1, box: 1 };
  if (st.phase === "enter") {
    if (st.t < fire) {
      const c = light ? chestLight(st.t) : { lid: lidAt(st.t), ...atStock };
      return { ...c, fork: 1, bag: 1 };
    }
    const pt = st.t - fire;
    if (pt < P.dur) return { lid: D.chest.open, ...atStock, fork: 1 - cross(pt, grabF, 0.15), bag: 1 - cross(pt, grabB, 0.15) };
    const ct = pt - P.dur;
    if (ct < M.close.dur) return { lid: closeLid(D.chest.open, ct), ...atStock, fork: 0, bag: 0 };
    return { lid: 0, ...atStock, fork: 0, bag: 0 };
  }
  if (st.phase === "loop") return { lid: 0, ...atStock, fork: 0, bag: 0 };
  // The exit: from a cut in the chest's part, tidied there; otherwise the stow at its end.
  if (st.cut && st.stopped?.phase === "enter") {
    const s = st.stopped.t;
    if (s < fire) {
      const c = light ? chestTidy(fireState(true, s), st.t) : { lid: closeLidAt(lidAt(s), Math.min(CLOSE.dur, st.t)), ...atStock };
      return { ...c, fork: 1, bag: 1 };
    }
    if (s < fire + P.dur) {
      const back = Math.max(0, s - fire - st.t * 1.4);
      if (back > 0) return { lid: D.chest.open, ...atStock, fork: 1 - cross(back, grabF, 0.15), bag: 1 - cross(back, grabB, 0.15) };
      return { lid: closeLidAt(D.chest.open, Math.min(CLOSE.dur, st.t - (s - fire) / 1.4)), ...atStock, fork: 1, bag: 1 };
    }
    if (s < fire + P.dur + M.close.dur) return { lid: closeLid(D.chest.open, Math.min(M.close.dur, s - fire - P.dur + st.t)), ...atStock, fork: 0, bag: 0 };
  }
  const exit = spanOf(def.exit, st.walk);
  const putAt = exit - (st.cut ? Math.max(M.stow.dur, FIRE_TIDY.total, M.close.dur, M.pick.dur * 1.4 + CLOSE.dur) + 0.3 : M.stow.dur);
  const lt = st.t - putAt;
  if (lt < 0) return { lid: 0, ...atStock, fork: 0, bag: 0 };
  const W = M.stow;
  return { lid: stowLid(Math.min(lt, W.dur)), ...atStock, fork: cross(lt, W.fork[0] + 0.75 * (W.fork[1] - W.fork[0]), 0.15), bag: cross(lt, W.bag[0] + 0.75 * (W.bag[1] - W.bag[0]), 0.15) };
}

