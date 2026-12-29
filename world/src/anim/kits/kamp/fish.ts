import * as THREE from "three";
import type { Vec3 } from "../../../character/pose";
import { forwardOf, rightOf, type Point } from "../../../layout";
import { FLOAT_KIND, LINE_KIND, ROD_KIND, TONGS_KIND, pieceKind } from "../../../fx/props/kamp-meals";
import { ROD_IN_RACK } from "../../../station/kamp/models";
import { FLOAT, PLATE, ROD, TONGS, TROUT } from "../../../station/kamp/stock";
import type { Frame, Held } from "../../frame";
import { smooth } from "../../sequence";
import { clamp01, pathOf, plantedStep, standing } from "../kit";
import { lookTo, seg } from "../private/util";
import { restHand } from "../bar/common";
import { pivot } from "../salon/common";
import type { Spot } from "../types";
import { D, beside, bowed, handFor, heldAt, mix3, originFor, reach, rotated, stockYaw } from "./geo";
import {
  FORK_BACK,
  MEAL,
  atGrill,
  carryForkHand,
  carryFull,
  carryPlateHand,
  cookDur,
  cookPlate,
  cookingFrame,
  eatingFrame,
  finishFrame,
  forkBackFrame,
  forkHome,
  frozenCarry,
  frozenOf,
  frozenPlate,
  frozenRise,
  grateSurface,
  handover,
  onSurface,
  plateAtHand,
  riseFrame,
  sitFrame,
  tongsAt,
  tongsHeld,
  tongsHome,
  type Cook,
  type Frozen,
} from "./meal";
import { stroll, tripMove, type CutFrom, type Leg, type TripDef } from "./trip";

// Fishing at the camp pond, and eating the catch (the hunger need, the trout). On the deck the engram takes the rod out
// of its rack, casts, waits with the float on the water, and when it dips strikes and reels the trout in; holding the
// rod up it lifts the trout out, takes it off the hook into the left hand and stands the rod back in its rack. At the
// grill it lays the trout on the grate, takes a tin plate off the shelf's stack and the tongs, cooks it (turned once)
// and serves it onto the plate; a fork from the cutlery tin, then the camp chair nearest the deck (the screen and the
// server both take the chair nearest the deck's stand), and eats. Then back at the grill the fork goes into its tin and
// the plate back onto the stack (stops: the deck, the grill, the chair, the grill).
//
// The line is drawn as straight lengths between the points it runs through: the rod's tip, the float's eye, and from
// the float's base the hook line down to the hook (the trout's mouth while it is hooked). In the water the float sits
// with its eye just above the surface; out of it, it hangs `FLOAT.dangle` under the tip.

export const FISH_MOVE = "kamp_fish";

// A cut's way up (FISH.marks: from the trout's landing to the end of the fishing, and a little over).
const FISH_RISE = 6.9;

export const FISH = {
  // The fishing at the deck (s): to the rack, the rod out, back to the stand, the cast, the wait, the bite, the strike,
  // the reel, the lift, the trout in hand, off the hook, to the rack, the rod in, back to the stand.
  marks: [0, 1.3, 2.1, 2.5, 3.4, 4.8, 6.2, 6.6, 7.8, 13.1, 14.0, 14.4, 17.6, 18.8, 19.6, 20.2, 21.5, 22.5, 23.0, 24.3],
  rackGap: 0.4,
  // How far in from the stand the engram steps to the rack.
  stepIn: 0.12,
  // Where the float lands (m ahead of the stand) and where the reel brings it (still on the water, past the rim).
  cast: 3.1,
  near: 1.15,
  // The rod held fishing (pitch from upright, rad), held up (lifting the trout, walking) and swung back to cast.
  fishing: 0.95,
  up: 0.06,
  back: -0.45,
  // How far the strike lifts the rod (and it stays there while the trout is reeled in).
  strike: 0.45,
  // The rod leant over to the left (its lean's heading off the body's, and how far) while the left hand takes the trout.
  aside: 1.1,
  leftTilt: 0.14,
  // The right hand on the rod while fishing (body frame: right, ahead, up).
  hold: { right: 0.06, fwd: 0.28, y: 1.06 },
  crank: 0.035,
  toGrill: 12.0,
  toChair: 10.0,
  // At the grill: the trout onto the grate, the top plate off the stack into the left hand, the tongs.
  load: [0, 0.5, 1.4, 1.9, 2.6, 3.2, 3.7, 4.4],
};

const F = FISH;

// Where the right hand takes the rod out of the rack: up its blank, at the height of the hand.
const TAKE_AT = { side: 0.035, up: 0.62 };
// The hand open beside the rod there, just before it closes on it (or once it has let go).
const OPEN_SIDE = 0.085;

// Which way along the rod's model x is the right hand's side for the engram facing the rack.
export function rackSide(rack: Spot): number {
  const a = rack.model(1, 0, 0);
  const c = rack.model(0, 0, 0);
  const r = rightOf(rack.look);
  return (a[0] - c[0]) * r.x + (a[2] - c[2]) * r.y >= 0 ? 1 : -1;
}
const W = D.pond.level;
const DOWN = new THREE.Vector3(0, -1, 0);

// ---- points and pieces ----------------------------------------------------------------------------------------------

export function headingTo(a: Point, b: Point): number {
  return Math.atan2(b.x - a.x, b.y - a.y);
}

// Where the engram takes the rod and stands it back: a step in from its stand on the deck (the stand is out on the free
// floor for the walking grid), facing the rack.
export function rackStand(rack: Spot): { at: Point; heading: number } {
  const f = forwardOf(rack.look);
  return { at: { x: rack.stand.x + f.x * F.stepIn, y: rack.stand.y + f.y * F.stepIn }, heading: rack.look };
}

// The way to the pond from the stand (the rack is behind the engram as it fishes).
export function pondLook(rack: Spot): number {
  return rack.look + Math.PI;
}

// A point on the water `ahead` m in front of the stand.
export function onWater(rack: Spot, ahead: number, y = W): Vec3 {
  const f = forwardOf(pondLook(rack));
  return [rack.stand.x + f.x * ahead, y, rack.stand.y + f.y * ahead];
}

export type RodPose = { at: Vec3; yaw: number; pitch: number };

// The rod in the rack.
export function rodInRack(rack: Spot): RodPose {
  return { at: rack.model(...ROD_IN_RACK.at), yaw: rack.place.yaw, pitch: -ROD_IN_RACK.tilt };
}

// The rod held with the right hand at `hand` on the rod's point `grip`.
export function rodAtGrip(hand: Vec3, heading: number, pitch: number, grip: Vec3): RodPose {
  return { at: originFor(hand, grip, heading, pitch), yaw: heading, pitch };
}

// The rod held with the right hand at `hand`, pointing the body's way pitched forward by `pitch`.
export function rodAtHand(hand: Vec3, heading: number, pitch: number): RodPose {
  return { at: originFor(hand, ROD.R, heading, pitch), yaw: heading, pitch };
}

export function rodHands(r: RodPose): { R: Vec3; L: Vec3; reel: Vec3; tip: Vec3 } {
  return { R: handFor(r.at, ROD.R, r.yaw, r.pitch), L: handFor(r.at, ROD.L, r.yaw, r.pitch), reel: handFor(r.at, ROD.reel, r.yaw, r.pitch), tip: handFor(r.at, ROD.tip, r.yaw, r.pitch) };
}

function mixRod(a: RodPose, b: RodPose, k: number, lift = 0): RodPose {
  const w = smooth(clamp01(k));
  const dy = Math.atan2(Math.sin(b.yaw - a.yaw), Math.cos(b.yaw - a.yaw));
  return { at: mix3(a.at, b.at, k, lift), yaw: a.yaw + dy * w, pitch: a.pitch + (b.pitch - a.pitch) * w };
}

// A straight length of line from `a` to `b`.
export function lineHeld(a: Vec3, b: Vec3, heading: number, o = 1): Held | null {
  const d: Vec3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const len = Math.hypot(...d);
  if (len < 1e-4 || o <= 0.001) return null;
  const pitch = Math.acos(Math.max(-1, Math.min(1, d[1] / len)));
  const yaw = Math.atan2(d[0], d[2]);
  return { ...heldAt(LINE_KIND, null, a, yaw, heading, pitch, 0, o), stretch: len };
}

// The tackle at a moment: the rod (in hand or not), the float's eye, the hook's end, the trout (its mouth on the hook,
// how far it is turned from swimming to hanging, its opacity) or none.
type Tackle = { rod: RodPose; hand: "R" | null; eye: Vec3; hook: Vec3; fish: { mouth: Vec3; hang: number; wriggle: number; o: number; hand: "L" | null; quat?: THREE.Quaternion } | null; o: number; floatYaw: number };

const SWIM = new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI / 2, 0, 0, "YXZ"));
const HANG = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, Math.PI / 2, "YXZ"));

// The trout's turn: swimming (upright, head toward the pull) to hanging head up from its mouth, a wriggle about the line.
export function fishRot(yaw: number, hang: number, wriggle: number): THREE.Quaternion {
  const turn = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw + wriggle);
  return turn.multiply(SWIM.clone().slerp(HANG, smooth(clamp01(hang))));
}

function eulerOf(q: THREE.Quaternion): Vec3 {
  const e = new THREE.Euler().setFromQuaternion(q, "YXZ");
  return [e.x, e.y, e.z];
}

export const TROUT_KIND = pieceKind("trout", 0, 0, 0);
const MOUTH = new THREE.Vector3(...TROUT.mouth);
// Where the left hand holds the trout (behind its head), in its own frame.
const GILLS: Vec3 = [TROUT.len / 2 - 0.07, TROUT.thick / 2, 0];

export function fishOrigin(mouth: Vec3, q: THREE.Quaternion): Vec3 {
  const m = MOUTH.clone().applyQuaternion(q);
  return [mouth[0] - m.x, mouth[1] - m.y, mouth[2] - m.z];
}

export function fishPoint(origin: Vec3, q: THREE.Quaternion, local: Vec3): Vec3 {
  const p = new THREE.Vector3(...local).applyQuaternion(q);
  return [origin[0] + p.x, origin[1] + p.y, origin[2] + p.z];
}

function fishHeld(at: Vec3, q: THREE.Quaternion, heading: number, hand: "L" | "R" | null, o: number): Held {
  const [x, y, z] = eulerOf(q);
  return { kind: TROUT_KIND, hand, opacity: o, at, rot: [x, y - heading, z] };
}

function tackleHelds(k: Tackle, heading: number, toward: number): Held[] {
  const out: Held[] = [];
  const tip = rodHands(k.rod).tip;
  out.push(heldAt(ROD_KIND, k.hand, k.rod.at, k.rod.yaw, heading, k.rod.pitch, 0, k.o));
  out.push(heldAt(FLOAT_KIND, null, k.eye, k.floatYaw, heading, 0, 0, k.o));
  const main = lineHeld(tip, k.eye, heading, k.o);
  if (main) out.push(main);
  const base: Vec3 = [k.eye[0], k.eye[1] - FLOAT.h, k.eye[2]];
  const hook = lineHeld(k.hook, base, heading, k.o);
  if (hook) out.push(hook);
  if (k.fish && k.fish.o > 0.001) {
    const q = k.fish.quat ?? fishRot(toward, k.fish.hang, k.fish.wriggle);
    out.push(fishHeld(fishOrigin(k.fish.mouth, q), q, heading, k.fish.hand, k.fish.o));
  }
  return out;
}

// The float hanging under the tip, the hook under it.
function dangling(tip: Vec3, swing = 0, heading = 0): { eye: Vec3; hook: Vec3 } {
  const s = rotated([swing, 0, 0], heading);
  const eye: Vec3 = [tip[0] + s[0], tip[1] - FLOAT.dangle, tip[2] + s[2]];
  return { eye, hook: [eye[0], eye[1] - FLOAT.h - FLOAT.drop, eye[2]] };
}

function floating(at: Vec3, dip = 0): { eye: Vec3; hook: Vec3 } {
  const eye: Vec3 = [at[0], W + 0.02 - dip, at[2]];
  return { eye, hook: [eye[0], eye[1] - FLOAT.h - FLOAT.drop, eye[2]] };
}

// ---- the fishing ----------------------------------------------------------------------------------------------------

function holdHand(f: Frame): Vec3 {
  return beside({ x: f.x, y: f.y }, f.heading, F.hold.right, F.hold.fwd, F.hold.y);
}

function crankAt(r: RodPose, phase: number): Vec3 {
  const reel = rodHands(r).reel;
  const off = rotated([0.08, F.crank * Math.cos(phase), F.crank * Math.sin(phase) - 0.03], r.yaw, r.pitch);
  return [reel[0] + off[0], reel[1] + off[1], reel[2] + off[2]];
}

// The body through the fishing: at the stand facing the pond, at the rack facing the rod, the short walks between (a
// turn on the spot, then a few steps along the deck, turning to face the far end's way).
function fishBody(rack: Spot, lt: number, t: number): Frame {
  const m = F.marks;
  const rs = rackStand(rack);
  const stand = rack.stand;
  const pond = pondLook(rack);
  // Round from the rack to the pond or back: a turn on the spot (a few steps along the deck if the two are apart).
  const go = (lt0: number, lt1: number, toRack: boolean) => {
    const [p0, h0, p1, h1] = toRack ? [stand, pond, rs.at, rs.heading] : [rs.at, rs.heading, stand, pond];
    const dur = lt1 - lt0;
    const k = clamp01((lt - lt0) / dur);
    // A step in or out and a turn together (the step plants the feet, the pivot keeps the turn's heading).
    if (Math.hypot(p1.x - p0.x, p1.y - p0.y) < 0.3) {
      const turned = pivot(standing(p0.x, p0.y, h0, t), h0, h1, k);
      const f = plantedStep({ ...turned, heading: h1 }, standing(p1.x, p1.y, h1, t), k);
      f.heading = turned.heading;
      return f;
    }
    const out = headingTo(p0, p1);
    const turn = 0.35;
    if (k < turn) return pivot(standing(p0.x, p0.y, h0, t), h0, out, k / turn);
    return stroll(pathOf([p0, p1]), (k - turn) / (1 - turn), dur * (1 - turn), t, h1);
  };
  const bow = (a: number, b: number, c: number, lean: number) => bowed(rs.at, rs.heading, lt < b ? lean * smooth((lt - a) / (b - a)) : lean * (1 - smooth((lt - b) / (c - b))), t);
  // It comes to the stand facing the rack (the move's start) and steps in; at the end it steps back out to the stand.
  const step = (a: Point, b: Point, k: number) => plantedStep(standing(a.x, a.y, rs.heading, t), standing(b.x, b.y, rs.heading, t), k);
  if (lt < m[S.reach]) return step(stand, rs.at, lt / m[S.reach]);
  if (lt < m[S.back]) return bow(m[S.reach], m[S.lift], m[S.back], 0.22);
  if (lt < m[S.swing]) return go(m[S.back], m[S.swing], false);
  if (lt < m[S.toRack2]) return standing(stand.x, stand.y, pond, t);
  if (lt < m[S.rodIn]) return go(m[S.toRack2], m[S.rodIn], true);
  if (lt < m[S.home]) return bow(m[S.rodIn], m[S.letGo], m[S.home], 0.22);
  return step(rs.at, stand, clamp01((lt - m[S.home]) / (m[S.home + 1] - m[S.home])));
}

// The fishing's segments (FISH.marks): what each one is.
export const FISHING = { toRack: 0, reach: 1, lift: 2, back: 4, swing: 5, cast: 6, flight: 7, wait: 8, bite: 9, strike: 10, reel: 11, land: 12, grab: 13, unhook: 14, toRack2: 15, rodIn: 16, letGo: 17, home: 18 };

const S = FISHING;

// The tackle and the hands at `lt` of the fishing.
export function fishingAt(rack: Spot, lt: number, t: number): { f: Frame; k: Tackle; R: Vec3 | null; L: Vec3 | null; wR: number; wL: number; toward: number } {
  const m = F.marks;
  const q = seg(lt, m);
  const f = fishBody(rack, lt, t);
  const heading = f.heading;
  const inRack = rodInRack(rack);
  const restR = restHand(f, "R");
  const restL = restHand(f, "L");
  const toward = rack.look;
  const upHand = holdHand(f);
  // The hand's hold on the rod's blank to take it out of the rack (on the deck's side of it), and open beside it.
  const side = rackSide(rack);
  const TAKE: Vec3 = [TAKE_AT.side * side, TAKE_AT.up, 0];
  const OPEN: Vec3 = [OPEN_SIDE * side, TAKE_AT.up, 0];
  const up = rodAtHand(upHand, heading, F.up);
  const upT = rodAtGrip(upHand, heading, F.up, TAKE);
  // The rod just out of the rack's hook, drawn toward the stand.
  const out = rack.model(0, 0, 0.14);
  const base = rack.model(0, 0, 0);
  const pulled: RodPose = { ...inRack, at: [inRack.at[0] + out[0] - base[0], inRack.at[1], inRack.at[2] + out[2] - base[2]] };
  // Held up and turned a little to the left, so the trout hangs where the left hand takes it.
  const aside = F.aside;
  const upLeft: RodPose = { at: originFor(upHand, ROD.R, heading + aside, F.leftTilt), yaw: heading + aside, pitch: F.leftTilt };
  const reelEnd = (m[S.land] - m[S.reel]) * 9;
  let rod: RodPose = inRack;
  let hand: "R" | null = null;
  let o = 1;
  let R: Vec3 | null = null;
  let L: Vec3 | null = null;
  let wR = 1;
  let wL = 1;
  let line: { eye: Vec3; hook: Vec3 } | null = null;
  let fish: Tackle["fish"] = null;
  const cast = onWater(rack, F.cast);
  const near = onWater(rack, F.near);
  // The forward swing of the cast and where the float leaves the tip.
  const castPitch = (k: number) => F.back + (F.fishing - F.back) * smooth(clamp01(k * 1.6));
  const release = m[S.cast] + 0.25;
  const thrown = () => dangling(rodHands(rodAtHand(upHand, heading, castPitch((release - m[S.cast]) / (m[S.flight] - m[S.cast])))).tip).eye;
  const flying = (k: number) => {
    const eye = mix3(thrown(), floating(cast).eye, k, 1.0);
    return { eye, hook: [eye[0], eye[1] - FLOAT.h - FLOAT.drop, eye[2]] as Vec3 };
  };
  if (q.i === S.toRack) {
    // The rod still in its rack (the rack's own).
    R = restR;
    wR = 0;
    o = 0;
  } else if (q.i === S.reach) {
    // The right hand to the rod in the rack, high on its blank; the rod comes into the hand there.
    // The hand comes to the rod (just short of it), the rack's rod becomes the one in the hand, the hand closes on it.
    const dur = m[S.lift] - m[S.reach];
    const closeAt = (dur - 0.15) / dur;
    R = q.k < closeAt ? mix3(restR, handFor(inRack.at, OPEN, inRack.yaw, inRack.pitch), clamp01(q.k / (closeAt - 0.25)), 0.05) : handFor(inRack.at, mix3(OPEN, TAKE, smooth((q.k - closeAt) / (1 - closeAt))), inRack.yaw, inRack.pitch);
    wR = smooth(q.k / 0.3);
    o = handover(m[S.lift] - 0.25, lt);
    hand = o > 0 ? "R" : null;
  } else if (q.i < S.back) {
    // Out of the rack and up in front, upright in the right hand.
    const k = (lt - m[S.lift]) / (m[S.back] - m[S.lift]);
    hand = "R";
    // Drawn out of the hook toward the engram first, then up and round in front.
    rod = k < 0.25 ? mixRod(inRack, pulled, k / 0.25) : mixRod(pulled, upT, (k - 0.25) / 0.75, 0.06);
    R = handFor(rod.at, TAKE, rod.yaw, rod.pitch);
  } else if (q.i === S.back) {
    hand = "R";
    rod = upT;
    R = handFor(rod.at, TAKE, rod.yaw, rod.pitch);
  } else if (q.i === S.swing) {
    // The left hand onto the reel, the right slides down to its grip above it; then the cast: the rod swung back over
    // the shoulder...
    hand = "R";
    const a = clamp01(q.k / 0.45);
    if (q.k < 0.45) {
      rod = mixRod(upT, up, a);
      R = handFor(rod.at, mix3(TAKE, ROD.R, smooth(a)), rod.yaw, rod.pitch);
      L = mix3(restL, crankAt(rod, 0), smooth(clamp01(a / 0.7)));
      wL = smooth(clamp01(a / 0.7));
    } else {
      rod = rodAtHand(upHand, heading, F.up + (F.back - F.up) * smooth((q.k - 0.45) / 0.55));
      L = crankAt(rod, 0);
    }
  } else if (q.i === S.cast || q.i === S.flight) {
    // ...and forward, the float flying out to land on the water.
    hand = "R";
    rod = rodAtHand(upHand, heading, castPitch((lt - m[S.cast]) / (m[S.flight] - m[S.cast])));
    line = lt < release ? dangling(rodHands(rod).tip) : flying(clamp01((lt - release) / (m[S.wait] - release)));
  } else if (q.i === S.wait) {
    // Waiting: the float riding the water.
    hand = "R";
    rod = rodAtHand(upHand, heading, F.fishing + 0.015 * Math.sin((lt - m[S.wait]) * 0.9));
    line = floating(cast, 0.004 * Math.sin((lt - m[S.wait]) * 2.3));
  } else if (q.i === S.bite) {
    // The bite: the float bobs, dips, bobs and goes under.
    hand = "R";
    rod = rodAtHand(upHand, heading, F.fishing + 0.015 * Math.sin((m[S.bite] - m[S.wait]) * 0.9) * (1 - smooth(q.k)));
    const dip = 0.004 * Math.sin((m[S.bite] - m[S.wait]) * 2.3) * (1 - q.k) + 0.012 * Math.abs(Math.sin(q.k * Math.PI * 4)) + 0.05 * smooth(clamp01((q.k - 0.7) / 0.3));
    line = floating(cast, dip);
  } else if (q.i === S.strike) {
    // The strike: the rod snaps up a little, the hook set; the trout on it, deep under the float.
    hand = "R";
    rod = rodAtHand(upHand, heading, F.fishing - F.strike * smooth(q.k));
    line = floating(cast, 0.05);
    fish = { mouth: line.hook, hang: 0, wriggle: 0, o: smooth(q.k), hand: null };
  } else if (q.i === S.reel) {
    // Reeling in: the left hand on the reel's handle, the float dragged in over the water, the trout under it.
    hand = "R";
    rod = rodAtHand(upHand, heading, F.fishing - F.strike + 0.05 * Math.sin(q.k * Math.PI * 3));
    L = crankAt(rod, (lt - m[S.reel]) * 9);
    const at = mix3(cast, near, smooth(q.k));
    line = floating(at, 0.05 - 0.01 * Math.sin(q.k * Math.PI));
    fish = { mouth: line.hook, hang: 0, wriggle: 0.3 * Math.sin(q.k * Math.PI * 9), o: 1, hand: null };
  } else if (q.i === S.land) {
    // The rod lifted up: the trout comes out of the water and swings in under the tip, hanging from its mouth.
    hand = "R";
    const k = smooth(q.k);
    rod = mixRod(rodAtHand(upHand, heading, F.fishing - F.strike), upLeft, k);
    const tip = rodHands(rod).tip;
    const hang = dangling(tip, 0.06 * Math.sin(q.k * Math.PI * 2) * (1 - q.k), heading);
    const water = floating(near, 0.05);
    const eye = mix3(water.eye, hang.eye, k, 0.15);
    line = { eye, hook: [eye[0], eye[1] - FLOAT.h - FLOAT.drop, eye[2]] };
    L = crankAt(rod, reelEnd);
    fish = { mouth: line.hook, hang: clamp01(q.k * 1.4), wriggle: 0.3 * Math.sin(q.k * Math.PI * 8), o: 1, hand: null };
  } else if (q.i === S.grab || q.i === S.unhook) {
    // The left hand takes the trout behind its head and works the hook out of its mouth; the hook line hangs free.
    hand = "R";
    rod = upLeft;
    const hang = dangling(rodHands(rod).tip);
    const mouth = hang.hook;
    const q0 = fishRot(toward, 1, 0);
    const gills = fishPoint(fishOrigin(mouth, q0), q0, GILLS);
    if (q.i === S.grab) {
      L = mix3(crankAt(rod, reelEnd), gills, q.k, 0.04);
      line = hang;
      fish = { mouth, hang: 1, wriggle: 0.3 * Math.sin(Math.PI * 8) * 0 + 0.3 * Math.sin(Math.PI * 8 * (1 + q.k)) * (1 - q.k), o: 1, hand: null };
    } else {
      L = gills;
      const free = Math.sin(Math.PI * q.k);
      line = { eye: hang.eye, hook: [mouth[0], mouth[1] + 0.02 * free, mouth[2]] };
      fish = { mouth, hang: 1, wriggle: 0, o: 1, hand: q.k >= 0.5 ? "L" : null };
    }
  } else {
    // To the rack with the trout in the left hand, the rod back in, back to the stand.
    // The rod lowered through the right hand as it goes, so the hand holds it high on the blank to stand it in.
    const upHigh = { ...rodAtGrip(upHand, heading, F.up, TAKE) };
    if (q.i === S.toRack2) {
      hand = "R";
      rod = mixRod(upLeft, upHigh, q.k);
    } else if (q.i === S.rodIn) {
      hand = "R";
      rod = q.k < 0.5 ? mixRod(upHigh, pulled, q.k / 0.5, 0.06) : mixRod(pulled, inRack, (q.k - 0.5) / 0.2);
      // In the rack, the hand opens a little, then the rack's own rod takes over from it.
      o = 1 - handover(m[S.letGo] - 0.1, lt);
    } else {
      rod = inRack;
      o = 0;
      R = restR;
      wR = q.i === S.letGo ? 1 - smooth(q.k) : 0;
    }
    if (q.i === S.toRack2) R = handFor(rod.at, mix3(ROD.R, TAKE, smooth(q.k)), rod.yaw, rod.pitch);
    else if (q.i === S.rodIn) R = handFor(rod.at, mix3(TAKE, OPEN, smooth(clamp01((q.k - 0.7) / 0.1))), rod.yaw, rod.pitch);
    else if (q.i === S.letGo) R = mix3(handFor(inRack.at, OPEN, inRack.yaw, inRack.pitch), restR, q.k);
    L = carryFishHand(f);
    fish = { mouth: carriedMouth(f), hang: 1, wriggle: 0, o: 1, hand: "L" };
    // From where it came off the hook to the carry at the left side.
    if (q.i === S.toRack2) {
      const k = smooth(q.k);
      const from = dangling(rodHands(upLeft).tip).hook;
      const qa = fishRot(toward, 1, 0);
      const qb = fishRot(heading + Math.PI / 2, 1, 0);
      const quat = qa.clone().slerp(qb, k);
      const mouth = mix3(from, carriedMouth(f), k, 0.03);
      fish = { mouth, hang: 1, wriggle: 0, o: 1, hand: "L", quat };
      L = fishPoint(fishOrigin(mouth, quat), quat, GILLS);
    }
  }
  if (q.i >= S.lift && q.i <= S.rodIn && R === null) R = rodHands(rod).R;
  if (q.i > S.swing && q.i <= S.strike && L === null) L = crankAt(rod, 0);
  if (!line) line = dangling(rodHands(rod).tip);
  return { f, k: { rod, hand, eye: line.eye, hook: line.hook, fish, o, floatYaw: rack.place.yaw }, R, L, wR, wL, toward };
}

// The trout carried in the left hand, hanging head up: the hand behind its head, at the carry.
export function carryFishHand(f: Frame): Vec3 {
  return beside({ x: f.x, y: f.y }, f.heading, -0.22, 0.26, 1.0);
}

function carriedMouth(f: Frame): Vec3 {
  const q = fishRot(f.heading + Math.PI / 2, 1, 0);
  const gills = new THREE.Vector3(...GILLS).applyQuaternion(q);
  const mouth = MOUTH.clone().applyQuaternion(q);
  const L = carryFishHand(f);
  return [L[0] - gills.x + mouth.x, L[1] - gills.y + mouth.y, L[2] - gills.z + mouth.z];
}

export function fishFrame(rack: Spot, lt: number, t: number): Frame {
  const s = fishingAt(rack, lt, t);
  const f = s.f;
  if (s.R) reach(f, "R", s.R, s.wR);
  if (s.L) reach(f, "L", s.L, s.wL);
  // Once in hand the trout turns with the body (it hangs at the hand's side).
  const q = seg(lt, F.marks).i;
  const toward = q > S.toRack2 ? f.heading + Math.PI / 2 : s.toward;
  f.held = tackleHelds(s.k, f.heading, toward);
  const look = q >= S.cast && q <= S.land ? s.k.eye : q === S.grab || q === S.unhook ? s.k.hook : rodHands(s.k.rod).R;
  lookTo(f, look, 0.6);
  return f;
}

// ---- at the grill: the trout onto the grate, a plate, the tongs ----------------------------------------------------------

const STACK_TOP = 3;

export function stackPlate(grill: Spot): { base: Vec3; yaw: number; grip: Vec3; hand: Vec3 } {
  const R = D.grill;
  const base = grill.model(R.plates[0], R.shelf.y + STACK_TOP * (PLATE.h - 0.002) - 0.002, R.plates[2]);
  const yaw = stockYaw(grill);
  const grip: Vec3 = [0, 0.006, -(PLATE.w / 2 - 0.014)];
  return { base, yaw, grip, hand: handFor(base, grip, yaw) };
}

function loadFish(grill: Spot, lt: number, t: number): Frame {
  const m = F.load;
  const q = seg(lt, m);
  const heading = grill.look;
  const lean = MEAL.lean * smooth(clamp01(lt / 0.5));
  const f = atGrill(grill, heading, lean, lt, fishLoadDur(), t, true, false);
  const restR = restHand(f, "R");
  const restL = restHand(f, "L");
  const grate = grateSurface(grill);
  const onGrate = onSurface("trout", 0, grate, 0, 0);
  const c: Cook = { meal: "trout", grill, heading, stand: grill.stand };
  const cook = cookPlate(c);
  const stack = stackPlate(grill);
  const home = tongsHome(grill);
  const held: Held[] = [];
  const turn = (a: number, b: number, k: number) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * smooth(clamp01(k));
  // The trout: from hanging in the left hand down onto the grate, lying on its side.
  const carryQ = fishRot(heading + Math.PI / 2, 1, 0);
  const carryO = fishOrigin(carriedMouth(bowed(grill.stand, heading, 0, t)), carryQ);
  const lieQ = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, onGrate.yaw, 0, "YXZ"));
  let L: Vec3 = restL;
  let wL = 1;
  if (q.i <= 1) {
    const k = q.i === 0 ? 0.3 * (lt / m[1]) : 0.3 + 0.7 * q.k;
    const quat = carryQ.clone().slerp(lieQ, smooth(k));
    const at = mix3(carryO, onGrate.at, smooth(k), 0.08);
    held.push(fishHeld(at, quat, heading, "L", 1));
    L = fishPoint(at, quat, GILLS);
  } else {
    held.push(fishHeld(onGrate.at, lieQ, heading, null, 1));
    if (q.i === 2) {
      const gills = fishPoint(onGrate.at, lieQ, GILLS);
      L = mix3(gills, restL, q.k, 0.04);
      wL = 1 - smooth(q.k);
    } else if (q.i === 3) {
      L = mix3(restL, cook.hand, q.k, 0.03);
      wL = smooth(q.k);
    } else L = cook.hand;
  }
  // The plate: the right hand takes the top one off the stack and brings it to the left over the grill's front.
  let R: Vec3 = restR;
  let wR = 1;
  let plate: { at: Vec3; yaw: number; hand: "L" | "R" | null; o: number } | null = null;
  const cookR = handFor(cook.base, [0, 0.006, -(PLATE.w / 2 - 0.014)], heading);
  if (q.i <= 1) {
    R = restR;
    wR = 0;
  } else if (q.i === 2) {
    R = mix3(restR, stack.hand, q.k, 0.04);
    wR = smooth(q.k / 0.3);
    const o = handover(m[3] - 0.1, lt);
    if (o > 0.001) plate = { at: stack.base, yaw: stack.yaw, hand: o >= 1 ? "R" : null, o };
  } else if (q.i === 3 || q.i === 4) {
    const k = (lt - m[3]) / (m[5] - m[3]);
    const at = mix3(stack.base, cook.base, k, 0.06);
    const yaw = turn(stack.yaw, heading, k);
    plate = { at, yaw, hand: "R", o: 1 };
    R = handFor(at, [0, 0.006, -(PLATE.w / 2 - 0.014)], yaw);
  } else if (q.i === 5) {
    plate = { at: cook.base, yaw: heading, hand: "L", o: 1 };
    R = mix3(cookR, home.hand, q.k, 0.04);
    const o = handover(m[6] - 0.1, lt);
    if (o > 0.001) held.push(heldAt(TONGS_KIND, "R", home.at, home.yaw, heading, 0, 0, o));
  } else {
    plate = { at: cook.base, yaw: heading, hand: "L", o: 1 };
    const pitch = -0.9;
    const top = onSurface("trout", 0, grate, 0, 0);
    const over = tongsAt([top.centre[0], top.centre[1] + top.h / 2 + 0.1, top.centre[2]], heading, pitch);
    const k = q.k;
    const at = mix3(home.at, over.at, k, 0.06);
    const yaw = home.yaw + Math.atan2(Math.sin(over.yaw - home.yaw), Math.cos(over.yaw - home.yaw)) * smooth(k);
    const pt = pitch * smooth(k);
    R = handFor(at, TONGS.grip, yaw, pt);
    held.push(q.i === m.length - 1 ? tongsHeld(over, heading, pitch) : heldAt(TONGS_KIND, "R", at, yaw, heading, pt, 0));
  }
  if (plate) held.push(heldAt("kamp.plate", plate.hand, plate.at, plate.yaw, heading, 0, 0, plate.o));
  reach(f, "R", R, wR);
  reach(f, "L", L, wL);
  lookTo(f, q.i === 2 || q.i === 5 ? (q.i === 2 ? stack.base : home.at) : grate.at, 0.6);
  f.held = held;
  return f;
}

export function fishLoadDur(): number {
  return F.load[F.load.length - 1];
}

// ---- back at the grill: the fork into its tin, the plate onto the stack -----------------------------------------------

export const STACK_BACK = { marks: [0, 0.5, 1.2, 1.5, 2.0, 2.5] };

// The plate (with what is still on it: `load`) from the left hand onto the top of the stack, by the right hand.
function stackBack(grill: Spot, lt: number, t: number, load: (base: Vec3, heading: number, hand: "L" | "R" | null) => Held[], scraps: boolean, into = false): Frame {
  const m = STACK_BACK.marks;
  const q = seg(lt, m);
  const heading = grill.look;
  const lean = q.i === 0 ? MEAL.lean * smooth(q.k) : q.i >= 4 ? MEAL.lean * (1 - smooth(q.k)) : MEAL.lean;
  const f = atGrill(grill, heading, lean, lt, m[m.length - 1], t, into, true);
  const restR = restHand(f, "R");
  const restL = restHand(f, "L");
  const stack = stackPlate(grill);
  const carryL = carryPlateHand(f);
  const carryBase = plateAtHand(carryL, heading);
  const grip: Vec3 = [0, 0.006, -(PLATE.w / 2 - 0.014)];
  const carryR = handFor(carryBase, grip, heading);
  const turn = (a: number, b: number, k: number) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * smooth(clamp01(k));
  let base = carryBase;
  let yaw = heading;
  let hand: "L" | "R" | null = "L";
  let R: Vec3 = restR;
  let wR = 1;
  let L: Vec3 | null = carryL;
  let wL = 1;
  if (q.i === 0) R = mix3(restR, carryR, q.k, 0.03);
  else if (q.i === 1) {
    // The right hand takes it, the left lets go; over the coals what is left on it is tipped off (a cut).
    hand = q.k >= 0.3 ? "R" : "L";
    R = carryR;
    L = mix3(carryL, restL, clamp01((q.k - 0.3) / 0.7));
    wL = 1 - smooth(clamp01((q.k - 0.3) / 0.7));
  } else if (q.i === 2 || q.i === 3) {
    hand = "R";
    L = null;
    const k = (lt - m[2]) / (m[4] - m[2]);
    base = mix3(carryBase, stack.base, k, 0.05);
    yaw = turn(heading, stack.yaw, k);
    R = handFor(base, grip, yaw);
  } else {
    hand = null;
    L = null;
    base = stack.base;
    yaw = stack.yaw;
    R = mix3(stack.hand, restR, q.k);
    wR = 1 - smooth(q.k);
  }
  reach(f, "R", R, wR);
  if (L) reach(f, "L", L, wL);
  // The plate stays on the stack (the stack's own top plate shows again as it goes).
  const o = q.i >= 4 ? 1 - smooth(clamp01((q.k - 0.4) / 0.4)) : 1;
  const held = load(base, yaw, hand);
  const plate = held.filter((h) => !h.kind.startsWith("kamp.piece.")).map((h) => ({ ...h, opacity: h.opacity * o }));
  // What a cut left on the plate is tipped onto the grate over the coals with the tongs' push, and burns away there.
  const food = held.filter((h) => h.kind.startsWith("kamp.piece."));
  const out: Held[] = [];
  if (scraps && food.length) {
    const grate = onSurface("trout", 0, grateSurface(grill), 1, 0);
    const k = q.i === 0 ? 0 : q.i === 1 ? smooth(q.k) : 1;
    const burn = 1 - smooth(clamp01((lt - m[2] - 0.1) / 0.4));
    for (const h of food) {
      const at = h.at ? mix3(h.at, [grate.at[0], grate.at[1], grate.at[2]], k, 0.06) : grate.at;
      const fixed = k < 1 ? at : grate.at;
      if (h.opacity * burn > 0.001) out.push({ ...h, hand: null, at: fixed, opacity: h.opacity * burn });
    }
  } else out.push(...food.map((h) => ({ ...h, opacity: h.opacity * o })));
  f.held = [...plate, ...out].filter((h) => h.opacity > 0.001);
  lookTo(f, stack.base, 0.6);
  return f;
}

function stackBackDur(): number {
  return STACK_BACK.marks[STACK_BACK.marks.length - 1];
}

// ---- the trip -----------------------------------------------------------------------------------------------------

export function fishDef(): TripDef {
  const fishDur = F.marks[F.marks.length - 1];
  const forkDur = FORK_BACK.marks[FORK_BACK.marks.length - 1];
  const putDur = forkDur + stackBackDur();
  const plateOnly = (f: Frame, base: Vec3) => [heldAt("kamp.plate", "L", base, f.heading, f.heading)];
  const enter: Leg[] = [
    { kind: "fish", at: 0, dur: fishDur, frame: (c, lt, t) => fishFrame(c.spots[0], lt, t) },
    {
      kind: "walk",
      from: 0,
      to: 1,
      budget: F.toGrill,
      carry: (_c, f) => carryTrout(f),
    },
    { kind: "load", at: 1, dur: fishLoadDur(), frame: (c, lt, t) => loadFish(c.spots[1], lt, t) },
    { kind: "cook", at: 1, dur: cookDur(1), frame: (c, lt, t) => cookingFrame({ meal: "trout", grill: c.spots[1], heading: c.spots[1].look, stand: c.spots[1].stand }, lt, t) },
    { kind: "walk", from: 1, to: 2, budget: F.toChair, carry: (_c, f) => carryFull("trout", f) },
    { kind: "sit", at: 2, dur: MEAL.sit, frame: (c, lt, t) => sitFrame("trout", c.spots[2], lt, t) },
  ];
  const exit: Leg[] = [
    { kind: "finish", at: 2, dur: MEAL.finish, frame: (c, lt, t, info) => finishFrame("trout", c.spots[2], lt, t, info) },
    { kind: "rise", at: 2, dur: MEAL.rise, frame: (c, lt, t) => riseFrame("trout", c.spots[2], lt, t) },
    { kind: "walk", from: 2, to: 3, budget: F.toChair, carry: (_c, f) => carryEmptyTrout(f) },
    {
      kind: "put",
      at: 3,
      dur: putDur,
      frame: (c, lt, t) =>
        lt < forkDur
          ? forkBackFrame(c.spots[3], lt, t, { kinds: [{ kind: "kamp.fork", opacity: 1 }], inHand: false }, plateOnly, { into: true, out: false })
          : stackBack(c.spots[3], lt - forkDur, t, (base, yaw, hand) => [heldAt("kamp.plate", hand, base, yaw, c.spots[3].look)], false),
    },
  ];
  const frozen = (from: CutFrom): Frozen => frozenOf("trout", from.info.from, () => ({ pieces: [], fork: { kinds: [], inHand: false }, plate: 1 }));
  return {
    id: FISH_MOVE,
    item: "kamp_fishing",
    held: ROD_KIND,
    stops: ["kamp_fishing", "kamp_grill", "kamp_chair", "kamp_grill"],
    enter,
    loop: MEAL.loopMarks[MEAL.loopMarks.length - 1],
    work: (c, t, cycle) => eatingFrame("trout", c.spots[2], t, cycle),
    exit,
    cut: {
      // Long enough for the fishing to go on to its end at its own pace from where a trout is out of the water; the
      // other ways up take their usual time and then stand.
      riseDur: FISH_RISE,
      rise: (c, from, q, t) => {
        const st = stageOf(from);
        const k = clamp01((q * FISH_RISE) / MEAL.rise);
        if (st === "deck") return deckTidy(c.spots[0], from, k, t);
        // A trout already out of the water: the fishing goes on (the trout into the hand, the rod into its rack).
        if (st === "landed") return fishFrame(c.spots[0], Math.min(fishDur, from.lt + q * FISH_RISE), t);
        if (st === "chair") return frozenRise("trout", c.spots[2], frozen(from), depthOf(from), k, t, from.info.from);
        return null;
      },
      carry: (_c, from, f) => {
        const st = stageOf(from);
        if (st === "deck") {
          f.held = [];
          return f;
        }
        if (st === "landed" || st === "carry") return carryTrout(f);
        if (st === "grill") return frozenCarry("trout", frozen(from), f, false);
        return frozenCarry("trout", frozen(from), f, true);
      },
      putDur,
      put: (c, from, lt, t) => {
        const st = stageOf(from);
        const grill = c.spots[3];
        const z = frozen(from);
        if (st === "deck" || st === "landed" || st === "carry") return standing(grill.stand.x, grill.stand.y, grill.look, t);
        if (st === "put") return fishPutFrom(grill, from, lt, t);
        const fork = st !== "grill" && z.fork.kinds.length > 0;
        const plate = (f: Frame, base: Vec3) => frozenPlate("trout", z, base, f.heading, "L");
        if (fork && lt < forkDur) return forkBackFrame(grill, lt, t, z.fork, plate, { into: true, out: false });
        const at = fork ? lt - forkDur : lt;
        return stackBack(grill, Math.min(stackBackDur(), at), t, (base, yaw, hand) => frozenPlate("trout", { ...z, fork: { kinds: [], inHand: false } }, base, yaw, hand), true, !fork);
      },
      here: (_c, from) => stageOf(from) === "put",
      // A trout caught but not cooked goes back into the pond, at the deck's stand, before the engram goes to the grill.
      via: {
        stop: (_c, from) => (stageOf(from) === "carry" || stageOf(from) === "landed" ? 0 : null),
        dur: RELEASE.dur,
        frame: (c, _from, lt, t) => releaseFrame(c.spots[0], lt, t),
        carry: (_c, _from, f) => {
          f.held = [];
          return f;
        },
      },
    },
  };
}

// Walking with the trout hanging in the left hand.
function carryTrout(f: Frame): Frame {
  const L = carryFishHand(f);
  reach(f, "L", L);
  const q = fishRot(f.heading + Math.PI / 2, 1, 0);
  f.held = [fishHeld(fishOrigin(carriedMouth(f), q), q, f.heading, "L", 1)];
  return f;
}

function carryEmptyTrout(f: Frame): Frame {
  const L = carryPlateHand(f);
  reach(f, "L", L);
  const base = plateAtHand(L, f.heading);
  const fork = rotated([-0.04, 0.006, -0.02], f.heading);
  f.held = [heldAt("kamp.plate", "L", base, f.heading, f.heading), heldAt("kamp.fork", null, [base[0] + fork[0], base[1] + fork[1], base[2] + fork[2]], f.heading - 0.5, f.heading)];
  return f;
}

// Where along the trip a cut found it.
type Stage = "deck" | "landed" | "carry" | "grill" | "walk" | "chair" | "put";

function stageOf(from: CutFrom): Stage {
  if (from.phase === "loop") return "chair";
  if (from.phase === "enter" && from.leg === 0) return from.lt >= F.marks[S.land] ? "landed" : "deck";
  if (from.phase === "enter") return (["deck", "carry", "grill", "grill", "walk", "chair"] as Stage[])[from.leg] ?? "walk";
  return (["chair", "chair", "walk", "put"] as Stage[])[from.leg] ?? "walk";
}

function depthOf(from: CutFrom): number {
  if (from.phase === "enter") return clamp01(from.lt / MEAL.sit);
  if (from.phase === "exit" && from.leg === 1) return 1 - clamp01(from.lt / MEAL.rise);
  return 1;
}

// A cut while putting back at the grill: the put goes on from where it was.
function fishPutFrom(grill: Spot, from: CutFrom, lt: number, t: number): Frame {
  const forkDur = FORK_BACK.marks[FORK_BACK.marks.length - 1];
  const at = Math.min(forkDur + stackBackDur(), from.lt + lt);
  const plateOnly = (f: Frame, base: Vec3) => [heldAt("kamp.plate", "L", base, f.heading, f.heading)];
  return at < forkDur
    ? forkBackFrame(grill, at, t, { kinds: [{ kind: "kamp.fork", opacity: 1 }], inHand: false }, plateOnly, { into: true, out: false })
    : stackBack(grill, at - forkDur, t, (base, yaw, hand) => [heldAt("kamp.plate", hand, base, yaw, grill.look)], false);
}

// ---- a cut at the pond: the trout back into the water, the rod back in its rack ------------------------------------------

export const RELEASE = { turn: 0.7, toss: 2.4, dur: 3.8 };

// At the stand facing the pond: the trout (from the left hand, or from the hook) lowered over the rim and let go into
// the water, where it goes under.
function releaseFrame(rack: Spot, lt: number, t: number): Frame {
  // Round from the rack to the pond with the trout in hand, the toss, round to the rack again.
  const pond = pondLook(rack);
  const R0 = RELEASE;
  if (lt < R0.turn) return carryTrout(pivot(standing(rack.stand.x, rack.stand.y, rack.look, t), rack.look, pond, lt / R0.turn));
  if (lt > R0.turn + R0.toss) {
    const f = pivot(standing(rack.stand.x, rack.stand.y, pond, t), pond, rack.look, (lt - R0.turn - R0.toss) / (R0.dur - R0.turn - R0.toss));
    f.held = [];
    return f;
  }
  return tossFrame(rack, lt - R0.turn, t);
}

function tossFrame(rack: Spot, lt: number, t: number): Frame {
  const pond = pondLook(rack);
  const f = bowed(rack.stand, pond, 0.4 * Math.sin(Math.PI * clamp01(lt / RELEASE.toss)), t);
  const k = clamp01(lt / RELEASE.toss);
  const start = carriedMouth(standing(rack.stand.x, rack.stand.y, pond, t));
  // The left hand out over the rim, and where the trout, let go from it with a little toss, goes into the water.
  const over = beside(rack.stand, pond, -0.16, 0.42, 1.02);
  const water = onWater(rack, 1.2, W - 0.12);
  const q = fishRot(pond + Math.PI / 2, 1, 0.2 * Math.sin(lt * 9));
  let mouth: Vec3;
  let o = 1;
  let hand: "L" | null = "L";
  if (k < 0.5) mouth = mix3(start, over, k / 0.5, 0.05);
  else {
    // Let go over the water: it drops in and goes under.
    hand = null;
    const d = clamp01((k - 0.5) / 0.3);
    mouth = mix3(over, water, d, 0.18);
    o = 1 - smooth(clamp01((k - 0.62) / 0.2));
  }
  const at = fishOrigin(mouth, q);
  if (k < 0.5) reach(f, "L", fishPoint(at, q, GILLS));
  else reach(f, "L", fishPoint(fishOrigin(over, q), q, GILLS), 1 - smooth((k - 0.5) / 0.5));
  f.held = o > 0.001 ? [fishHeld(at, q, f.heading, hand, o)] : [];
  lookTo(f, over, 0.6);
  return f;
}

// A cut while fishing, before a trout is out of the water: the float reeled back in to hang under the tip, the rod
// stood back in its rack (a trout on the hook slips off and goes, under the water); then on to the grill.
function deckTidy(rack: Spot, from: CutFrom, q: number, t: number): Frame {
  const stopped = fishingAt(rack, from.lt, t);
  const s0 = stopped.k;
  const inRack = rodInRack(rack);
  const rs = rackStand(rack);
  const f0 = stopped.f;
  // The body: from where it stood to the rack, bowed to stand the rod in, upright again.
  let f: Frame;
  if (q < 0.35) {
    const k = q / 0.35;
    const turned = pivot(standing(f0.x, f0.y, f0.heading, t), f0.heading, rs.heading, k);
    f = plantedStep({ ...turned, heading: rs.heading }, standing(rs.at.x, rs.at.y, rs.heading, t), k);
    f.heading = turned.heading;
  } else if (q < 0.86) f = bowed(rs.at, rs.heading, 0.15 * Math.sin(Math.PI * clamp01((q - 0.35) / 0.5)), t);
  else {
    // Back out to the stand.
    f = plantedStep(standing(rs.at.x, rs.at.y, rs.heading, t), standing(rack.stand.x, rack.stand.y, rs.heading, t), (q - 0.86) / 0.14);
  }
  const held: Held[] = [];
  let R: Vec3 | null = null;
  let wR = 1;
  if (s0.hand === "R") {
    // The rod from where it was to the rack, let go there; the float comes in to hang under the tip as it goes.
    const k = clamp01((q - 0.1) / 0.6);
    const rod = mixRod(s0.rod, inRack, k, 0.05);
    const w = MEAL.handover / MEAL.rise;
    const o = s0.o * (1 - clamp01((q - (0.76 - w / 2)) / w));
    const hang = dangling(rodHands(rod).tip);
    const eye = mix3(s0.eye, hang.eye, smooth(clamp01(q / 0.6)), 0.05);
    held.push(...tackleHelds({ rod, hand: q < 0.76 ? "R" : null, eye, hook: [eye[0], eye[1] - FLOAT.h - FLOAT.drop, eye[2]], fish: null, o, floatYaw: rack.place.yaw }, f.heading, stopped.toward));
    R = q < 0.76 ? rodHands(rod).R : mix3(rodHands(inRack).R, restHand(f, "R"), clamp01((q - 0.76) / 0.1));
    wR = q < 0.76 ? 1 : 1 - smooth(clamp01((q - 0.76) / 0.1));
  } else if (s0.o > 0.001) {
    // Stopped as the hand reached the rod in its rack: it stays there.
    const o = s0.o * (1 - smooth(clamp01(q / 0.1)));
    if (o > 0.001) held.push(...tackleHelds({ ...s0, hand: null, o }, f.heading, stopped.toward));
    R = rodHands(inRack).R;
    wR = (stopped.wR ?? 1) * (1 - smooth(clamp01(q / 0.25)));
  }
  // A trout on the hook (under the water) goes.
  if (s0.fish && s0.fish.o > 0.001) {
    const o = s0.fish.o * (1 - smooth(clamp01(q / 0.1)));
    if (o > 0.001) {
      const qf = fishRot(stopped.toward, s0.fish.hang, 0);
      held.push(fishHeld(fishOrigin(s0.fish.mouth, qf), qf, f.heading, null, o));
    }
  }
  if (R) reach(f, "R", R, wR);
  f.held = held;
  lookTo(f, rodHands(inRack).R, 0.5);
  return f;
}

export const FISH_MOVES = [tripMove(fishDef())];

void carryForkHand;
void forkHome;
void PLATE;
void DOWN;
