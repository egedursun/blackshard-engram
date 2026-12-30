import * as THREE from "three";
import type { Vec3 } from "../../../character/pose";
import { FIRE_STOCK } from "../../../station/kamp/fire-stock";
import { blend, type Frame, type Held } from "../../frame";
import { smooth } from "../../sequence";
import { nearestOf } from "../../spots";
import { restHand } from "../bar/common";
import { body, clamp01, plantedStep, standing } from "../kit";
import { lookTo } from "../private/util";
import { pivot } from "../salon/common";
import type { Spot } from "../types";
import { CHEST_LID, heldPose, kneeling, kneelingBoth, lidHand, mixPose, onPose, poseBy, poseOf, KNEEL, type Pose } from "./chest";
import { D, mix3, reach } from "./geo";
import type { TripCtx, Work } from "./trip";

// Lighting the campfire (the owner's decision of 29 Dec: the engram lights it with matches and kindling from the
// supply chest). Down on one knee at the chest it lifts the lid, takes the kindling bundle in the right hand and the
// matchbox in the left, gets up, turns round and goes down on both knees against the pit's wall; bowing over the wall
// it lays the bundle in the pit, its far end on the near log of the lay, takes a match out of the box, strikes it on
// the box's strip and holds the flame to the bundle until it catches; shakes the match out and drops it in the pit;
// then back to the chest, where the matchbox goes back on the tray. The bundle burns down as the fire takes (the camp
// scene's flames, from the server's lit_at: the end of this move's `light` leg is the moment the kindling catches,
// kamp.rs light_ms). The lid stays open: the pastime takes what it needs from the chest next.

type Band = readonly [number, number];

export const LIGHT = {
  kneel0: [0, 1.0] as Band,
  toLid: 0.4,
  lidUp: [1.0, 1.8] as Band,
  takeK: [1.8, 2.8] as Band,
  takeM: [2.8, 3.8] as Band,
  lift: [3.8, 4.8] as Band,
  turn: [4.8, 6.4] as Band,
  kneel1: [6.4, 7.4] as Band,
  lay: [7.4, 8.4] as Band,
  pick: [8.4, 9.4] as Band,
  strike: [9.4, 9.8] as Band,
  hold: [9.8, 11.2] as Band,
  catch: 11.0,
  shake: [11.2, 12.0] as Band,
  rise1: [12.0, 12.8] as Band,
  back: [12.8, 14.0] as Band,
  kneel2: [14.0, 14.8] as Band,
  putM: [14.6, 15.4] as Band,
  total: 16.0,
  // How far the body bows over the chest to reach the tray, and over the pit's wall.
  bow: 0.34,
  over: 0.95,
  // Opening the lid alone (the fire already burns): kneel, lift.
  open: 2.6,
  handover: 0.15,
  burnOut: [12.6, 15.4] as Band,
  // The lid is lifted by hand all the way to its hinges' stop (D.chest.open), where it stands.
  raise: D.chest.open,
  // Where the engram kneels at the pit (from the pit's centre toward the chest) and where it lays the bundle: its
  // middle `nest` from the centre, tilted up toward the centre by `tilt` so its far end rests on the near log.
  kneelAt: 0.77,
  nest: 0.345,
  nestY: 0.088,
  tilt: 0.39,
};

const L = LIGHT;
const OPEN = D.chest.open;

function inBand(t: number, b: Band): number {
  return clamp01((t - b[0]) / (b[1] - b[0]));
}

function at(b: Band, k: number): number {
  return b[0] + k * (b[1] - b[0]);
}

// A crossfade centred on `at` (the hand is closed on the piece, or the piece changes state there).
export function cross(t: number, mid: number): number {
  return clamp01((t - (mid - L.handover / 2)) / L.handover);
}

// The moments a piece changes hands or state.
const T = {
  kindling: at(L.takeK, 0.75),
  box: at(L.takeM, 0.75),
  laid: at(L.lay, 0.75),
  match: at(L.pick, 0.55),
  lit: at(L.strike, 0.75),
  spent: at(L.shake, 0.25),
  dropped: at(L.shake, 0.55),
  boxBack: at(L.putM, 0.75),
};

// The chest's lid through the lighting (or the opening alone), for the frames and the chest's fx.
export function lidAt(t: number): number {
  if (t < L.lidUp[0]) return 0;
  if (t < L.lidUp[1]) return L.raise * smooth(inBand(t, L.lidUp));
  return L.raise + (OPEN - L.raise) * smooth(clamp01((t - L.lidUp[1]) / 0.4));
}

export function fireOf(chest: Spot): Spot {
  return nearestOf("kamp_fire", chest.stand);
}

const KB = FIRE_STOCK.kindling;
const MB = FIRE_STOCK.matchbox;
const MT = FIRE_STOCK.match;

// The bundle is held by its tie, the box from above, the match by its butt.
const GRIP = { kindling: [0, KB.w * 2.9, 0] as Vec3, box: [0, MB.h + 0.012, 0] as Vec3, match: [0, 0.008, 0] as Vec3 };

export type Lighting = { ch: Spot; fp: Spot };

const Y = new THREE.Vector3(0, 1, 0);
const Z = new THREE.Vector3(0, 0, 1);

type Pit = { centre: Vec3; u: [number, number]; kneel: { x: number; y: number }; heading: number; nest: Pose };

// The pit as the lighting sees it: its centre, the unit way from it toward the chest, the kneeling point against the
// wall on that side facing the centre, and the laid bundle's pose.
function pitOf(g: Lighting): Pit {
  const c = g.fp.model(0, 0, 0);
  const dx = g.ch.stand.x - c[0];
  const dy = g.ch.stand.y - c[2];
  const n = Math.hypot(dx, dy) || 1;
  const u: [number, number] = [dx / n, dy / n];
  const kneel = { x: c[0] + u[0] * L.kneelAt, y: c[2] + u[1] * L.kneelAt };
  const heading = Math.atan2(-u[0], -u[1]);
  // The bundle's sticks run along its own x: turned so +x points to the centre, then tilted up at that end.
  const yaw = Math.atan2(u[1], -u[0]);
  const quat = new THREE.Quaternion().setFromAxisAngle(Y, yaw).multiply(new THREE.Quaternion().setFromAxisAngle(Z, L.tilt));
  const nest = { at: [c[0] + u[0] * L.nest, L.nestY, c[2] + u[1] * L.nest] as Vec3, quat };
  return { centre: c, u, kneel, heading, nest };
}

function stockPoses(g: Lighting): { box: Pose; kindling: Pose } {
  return { box: poseOf(g.ch, D.chest.matchbox), kindling: poseOf(g.ch, D.chest.kindling) };
}

function yawQ(heading: number): THREE.Quaternion {
  return new THREE.Quaternion().setFromAxisAngle(Y, heading);
}

// Carried in front of the body, at hip height whether it kneels or stands: the bundle in the right hand, the box in
// the left; the box held up before the chest for the strike.
function drop(f: Frame): number {
  return f.body.hips[1] ?? 0;
}

// Bowed over the pit's wall the hands go forward and down with the shoulders (`over` 0..1 of the bow).
function carryKindling(f: Frame, over = 0): Pose {
  return poseBy(body(f, [-0.17, 0.9 + drop(f) * 0.72 - 0.12 * over, 0.22 + 0.3 * over]), GRIP.kindling, yawQ(f.heading));
}

function carryBox(f: Frame, over = 0): Pose {
  return poseBy(body(f, [0.17, 0.9 + drop(f) * 0.72 - 0.12 * over, 0.22 + 0.3 * over]), GRIP.box, yawQ(f.heading));
}

function strikeBox(f: Frame, over = 1): Pose {
  return poseBy(body(f, [0.1, 0.86 + drop(f) * 0.72 - 0.1 * over, 0.4 + 0.12 * over]), GRIP.box, yawQ(f.heading));
}

// How far into its bow over the pit's wall the body is at `t` (0..1).
function overAt(t: number): number {
  return bump(t, PIT_BOW.down, PIT_BOW.up);
}

// ---- the body ------------------------------------------------------------------------------------------------------

function bump(t: number, up: Band, down: Band): number {
  return smooth(inBand(t, up)) - smooth(inBand(t, down));
}

function chestBow(t: number): number {
  return L.bow * (bump(t, [1.2, 2.0], [3.9, 4.7]) + bump(t, [14.1, 14.8], [15.4, 16.0]));
}

const PIT_BOW = { down: [6.6, 7.5] as Band, up: [11.6, 12.6] as Band };

// Turning from one stand to another, standing: a pivot with planted steps.
function stepTo(a: { x: number; y: number }, ha: number, b: { x: number; y: number }, hb: number, q: number, t: number): Frame {
  const from = kneeling(a, ha, 0, 0, t);
  const to = kneeling(b, hb, 0, 0, t);
  const turned = pivot({ ...from }, ha, hb, q);
  const stepped = plantedStep({ ...turned, heading: hb }, to, q);
  stepped.heading = turned.heading;
  return stepped;
}

function lightBody(g: Lighting, t: number): Frame {
  const ch = g.ch;
  const p = pitOf(g);
  const k = (b: Band) => inBand(t, b);
  if (t < L.turn[0]) {
    const down = t < L.lift[0] ? smooth(k(L.kneel0)) : 1;
    return kneeling(ch.stand, ch.look, down, KNEEL.lean + chestBow(t), t);
  }
  if (t < L.turn[1]) {
    const q = k(L.turn);
    if (q < 0.35) return kneeling(ch.stand, ch.look, 1 - smooth(q / 0.35), KNEEL.lean * (1 - q / 0.35), t);
    return stepTo(ch.stand, ch.look, p.kneel, p.heading, (q - 0.35) / 0.65, t);
  }
  if (t < L.rise1[1]) {
    const down = t < L.rise1[0] ? smooth(k(L.kneel1)) : 1 - smooth(k(L.rise1));
    const over = L.over * overAt(t);
    return kneelingBoth(p.kneel, p.heading, down, over, t);
  }
  if (t < L.back[1]) return stepTo(p.kneel, p.heading, ch.stand, ch.look, k(L.back), t);
  return kneeling(ch.stand, ch.look, smooth(k(L.kneel2)), KNEEL.lean + chestBow(t), t);
}

// ---- the pieces ----------------------------------------------------------------------------------------------------

// The bundle's pose at `t` while it is out of the chest: on the tray, up to the carry, carried, laid in the pit.
function kindlingPose(g: Lighting, f: Frame, t: number): Pose {
  const s = stockPoses(g);
  if (t < L.lift[0]) return s.kindling;
  if (t < L.lift[1]) return mixPose(s.kindling, carryKindling(f), inBand(t, L.lift), 0.05);
  if (t < L.lay[0]) return carryKindling(f, overAt(t));
  return mixPose(carryKindling(f, overAt(t)), pitOf(g).nest, Math.min(1, inBand(t, L.lay) / 0.75), 0.06);
}

// The matchbox in the left hand: on the tray, up to the carry, held up for the match and the strike, back down, and
// back to the tray.
function boxPose(g: Lighting, f: Frame, t: number): Pose {
  const s = stockPoses(g);
  if (t < L.lift[0]) return s.box;
  if (t < L.lift[1]) return mixPose(s.box, carryBox(f, overAt(t)), inBand(t, L.lift), 0.05);
  if (t < L.pick[0]) return carryBox(f, overAt(t));
  if (t < L.hold[0]) return mixPose(carryBox(f, overAt(t)), strikeBox(f, overAt(t)), clamp01((t - L.pick[0]) / 0.45));
  if (t < L.putM[0]) return mixPose(strikeBox(f, overAt(t)), carryBox(f, overAt(t)), clamp01((t - L.hold[0]) / 0.6));
  return mixPose(carryBox(f, overAt(t)), s.box, Math.min(1, inBand(t, L.putM) / 0.75), 0.04);
}

// A match pinched by its butt, pointing ahead and up by `tilt` from straight up (its flame stands above its head).
function matchQuat(heading: number, tilt: number): THREE.Quaternion {
  return yawQ(heading).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), tilt));
}

const TILT = { pick: 0.3, strike: 1.15, hold: 1.25 };

function matchTilt(t: number): number {
  if (t < L.strike[0]) return TILT.pick + (TILT.strike - TILT.pick) * smooth(clamp01((t - T.match) / (L.strike[0] - T.match)));
  if (t < L.hold[0]) return TILT.strike;
  return TILT.strike + (TILT.hold - TILT.strike) * smooth(clamp01((t - L.hold[0]) / 0.5));
}

// Where the hand holds a match whose head is at `head`.
function handForHead(head: Vec3, quat: THREE.Quaternion): Vec3 {
  const v = new THREE.Vector3(0, MT.len + MT.head * 0.5 - GRIP.match[1], 0).applyQuaternion(quat);
  return [head[0] - v.x, head[1] - v.y, head[2] - v.z];
}

// The flame's mark: beside the bundle's raised far half, low, where it lies on the log.
function flameAt(p: Pit): Vec3 {
  return onPose(p.nest, [-0.03, 0.04, 0.055]);
}

// The right hand's way with the match: into the box, out with a match, struck along the strip, the flame to the bundle,
// shaken out over the pit.
function matchHand(g: Lighting, f: Frame, t: number): Vec3 {
  const box = boxPose(g, f, t);
  const inside = onPose(box, [MB.w * 0.3, MB.h * 0.75, 0]);
  const out = onPose(box, [MB.w * 0.3, MB.h + 0.06, 0.02]);
  const a = onPose(box, [-MB.w * 0.42, MB.h * 0.5, MB.d / 2 + 0.014]);
  const b = onPose(box, [MB.w * 0.45, MB.h * 0.5, MB.d / 2 + 0.03]);
  const p = pitOf(g);
  const tip = handForHead(flameAt(p), matchQuat(f.heading, TILT.hold));
  if (t < T.match) return inside;
  if (t < L.strike[0]) return mix3(inside, out, smooth((t - T.match) / (L.strike[0] - T.match)));
  if (t < L.strike[1]) {
    const q = inBand(t, L.strike);
    return q < 0.3 ? mix3(out, a, smooth(q / 0.3)) : mix3(a, b, (q - 0.3) / 0.7);
  }
  if (t < L.shake[0]) return mix3(b, tip, smooth(Math.min(1, inBand(t, L.hold) / 0.45)), 0.04);
  const q = inBand(t, L.shake);
  const wave = 0.025 * Math.sin(q * Math.PI * 8) * (1 - q);
  return [tip[0], tip[1] + 0.07 * smooth(Math.min(1, q * 2.5)) + wave, tip[2]];
}

// The spent match let go over the pit: it drops onto the ash beside the bundle and is lost in it.
function droppedMatch(g: Lighting, f: Frame, t: number): Held | null {
  const fall = clamp01((t - T.dropped) / 0.35);
  const gone = smooth(clamp01((t - T.dropped - 0.35) / 0.5));
  if (gone >= 1) return null;
  const p = pitOf(g);
  const from = matchHand(g, f, T.dropped);
  const to = onPose(p.nest, [-0.02, -0.03, 0.09]);
  const pos: Vec3 = [from[0] + (to[0] - from[0]) * fall, from[1] + (to[1] - from[1]) * fall * fall, from[2] + (to[2] - from[2]) * fall];
  const q = matchQuat(f.heading, TILT.hold).slerp(matchQuat(f.heading, Math.PI / 2), fall);
  return heldPose("kamp.match.spent", null, poseBy(pos, GRIP.match, q), f.heading, 1 - gone);
}

// ---- the hands as key tracks ---------------------------------------------------------------------------------------

type Target = (t: number) => Vec3 | null;
type Key = { at: number; ease: number; to: Target };

// A hand moving between targets: from each key it eases, over `ease`, from where the hand was to the key's own
// target; a null target is the hand at rest, let go (weight 0). Where the last key had finished its own ease the hand
// leaves that key's target as it is now (it may be moving); where a key comes before the last one's ease is done, it
// leaves from the point the hand had reached.
function track(keys: Key[], rest: Vec3, t: number, n = keys.length - 1): { p: Vec3; w: number } {
  let i = -1;
  for (let k = 0; k <= n; k++) if (t >= keys[k].at) i = k;
  if (i < 0) return { p: rest, w: 0 };
  const key = keys[i];
  const cur = key.to(t);
  let a: Vec3;
  let wa: number;
  if (i === 0) {
    a = rest;
    wa = 0;
  } else {
    const before = keys[i - 1];
    if (key.at - before.at >= before.ease) {
      const p = before.to(t);
      a = p ?? rest;
      wa = p ? 1 : 0;
    } else {
      const at = track(keys, rest, key.at, i - 1);
      a = at.p;
      wa = at.w;
    }
  }
  const q = key.ease > 0 ? smooth(clamp01((t - key.at) / key.ease)) : 1;
  const b = cur ?? rest;
  const wb = cur ? 1 : 0;
  return { p: mix3(a, b, q, wa && wb ? 0.04 : 0), w: wa + (wb - wa) * q };
}

function lit(opacity: number, list: Held[], h: (o: number) => Held): void {
  if (opacity > 0.001) list.push(h(opacity));
}

// The lighting at `t` (0..LIGHT.total): body, hands, the chest's stock in the hands, the bundle in the pit, the match.
export function lightFrame(g: Lighting, t: number): Frame {
  const f = lightBody(g, t);
  const s = stockPoses(g);
  const p = pitOf(g);
  const rest = { R: restHand(f, "R"), L: restHand(f, "L") };
  const held: Held[] = [];
  const kin = (tt: number) => onPose(kindlingPose(g, f, tt), GRIP.kindling);
  const R: Key[] = [
    { at: L.toLid, ease: L.lidUp[0] - L.toLid, to: (tt) => lidHand(g.ch, CHEST_LID, Math.min(lidAt(tt), L.raise)) },
    { at: L.takeK[0], ease: 0.7, to: kin },
    { at: T.laid + 0.05, ease: 0.6, to: (tt) => matchHand(g, f, tt) },
    { at: T.dropped, ease: 0.7, to: () => null },
  ];
  const Lk: Key[] = [
    { at: L.takeM[0], ease: 0.7, to: (tt) => onPose(boxPose(g, f, tt), GRIP.box) },
    { at: T.boxBack + 0.05, ease: 0.6, to: () => null },
  ];
  const r = track(R, rest.R, t);
  const l = track(Lk, rest.L, t);
  reach(f, "R", r.p, r.w);
  reach(f, "L", l.p, l.w);
  // The bundle: picked up off the tray, carried, laid; then unlit, catching, burning down as the fire takes.
  if (t >= T.kindling - L.handover && t < T.laid) {
    held.push(heldPose("kamp.kindling", "R", kindlingPose(g, f, t), f.heading, cross(t, T.kindling)));
  } else if (t >= T.laid && t < L.burnOut[1]) {
    const caught = cross(t, L.catch);
    const gone = smooth(inBand(t, L.burnOut));
    lit(1 - caught, held, (o) => heldPose("kamp.kindling", null, p.nest, f.heading, o));
    lit(caught * (1 - gone), held, (o) => heldPose("kamp.kindling.burning", null, p.nest, f.heading, o));
  }
  // The matchbox in the left hand.
  if (t >= T.box - L.handover && t < T.boxBack + L.handover) {
    const o = Math.min(cross(t, T.box), 1 - cross(t, T.boxBack));
    if (o > 0.001) held.push(heldPose("kamp.matchbox", "L", boxPose(g, f, t), f.heading, o));
  }
  // The match: out of the box, struck, shaken out, dropped.
  if (t >= T.match - L.handover && t < T.dropped) {
    const hand = matchHand(g, f, t);
    const pose = poseBy(hand, GRIP.match, matchQuat(f.heading, matchTilt(t)));
    const appear = cross(t, T.match);
    const l1 = cross(t, T.lit);
    const sp = cross(t, T.spent);
    lit(appear * (1 - l1), held, (o) => heldPose("kamp.match", "R", pose, f.heading, o));
    lit(l1 * (1 - sp), held, (o) => heldPose("kamp.match.lit", "R", pose, f.heading, o));
    lit(sp, held, (o) => heldPose("kamp.match.spent", "R", pose, f.heading, o));
  } else if (t >= T.dropped) {
    const m = droppedMatch(g, f, t);
    if (m) held.push(m);
  }
  const look = t < L.turn[0] + 0.6 || t >= L.back[1] - 0.4 ? onPose(s.kindling, [0, 0, 0]) : onPose(p.nest, [0, 0.05, 0]);
  lookTo(f, look, 0.6);
  f.held = held;
  return f;
}

// The chest's stock through the lighting, for its fx: the lid, the kindling and the matchbox on the tray (1 there).
export function chestLight(t: number): { lid: number; kindling: number; box: number } {
  return { lid: lidAt(t), kindling: 1 - cross(t, T.kindling), box: 1 - cross(t, T.box) + cross(t, T.boxBack) };
}

// Opening the lid alone (no lighting): kneel at the chest and lift it.
export function openFrame(g: Lighting, t: number): Frame {
  // A little further over the chest as the lid comes up to its stop, back by the end.
  const over = 0.2 * bump(t, [1.0, 1.6], [1.8, L.open]);
  const f = kneeling(g.ch.stand, g.ch.look, smooth(inBand(t, L.kneel0)), KNEEL.lean + over, t);
  const rest = restHand(f, "R");
  const R: Key[] = [
    { at: L.toLid, ease: L.lidUp[0] - L.toLid, to: (tt) => lidHand(g.ch, CHEST_LID, Math.min(lidAt(tt), L.raise)) },
    { at: L.lidUp[1], ease: L.open - L.lidUp[1], to: () => null },
  ];
  const r = track(R, rest, t);
  reach(f, "R", r.p, r.w);
  lookTo(f, onPose(stockPoses(g).kindling, [0, 0, 0]), 0.5);
  f.held = [];
  return f;
}

export const LIGHT_SPAN = { light: L.catch, rest: L.total - L.catch };

// Shutting the supply chest when the pastime has what it needs from it: still down on the knee, the right hand takes
// the standing lid at its top (bowing a little further over the chest for it), brings it down, lets go; up off the
// knee. `lid0` is how far it stands open.
export const CLOSE = { reach: [0, 0.9] as Band, down: [0.9, 1.7] as Band, off: [1.7, 2.2] as Band, up: [1.9, 2.7] as Band, dur: 2.7 };

export function closeLidAt(lid0: number, t: number): number {
  return lid0 * (1 - smooth(inBand(t, CLOSE.down)));
}

export function closeFrame(ch: Spot, t: number, lid0 = OPEN, from: Frame | null = null): Frame {
  const C = CLOSE;
  const over = 0.2 * bump(t, [0, 0.5], [C.down[0] + 0.3, C.off[1]]);
  const f = kneeling(ch.stand, ch.look, 1 - smooth(inBand(t, C.up)), KNEEL.lean + over, t);
  const rest = restHand(f, "R");
  const R: Key[] = [];
  const was = from?.hands.R;
  if (was && was.w > 0.01) R.push({ at: 0, ease: 0, to: () => [was.p[0], was.p[1] + (from?.rootY ?? 0), was.p[2]] });
  R.push({ at: 0, ease: C.reach[1], to: (tt) => lidHand(ch, CHEST_LID, closeLidAt(lid0, tt)) });
  R.push({ at: C.off[0], ease: C.off[1] - C.off[0], to: () => null });
  const r = track(R, rest, t);
  reach(f, "R", r.p, r.w);
  f.held = [];
  if (from && t < 0.5) {
    const out = blend(from, f, smooth(t / 0.5));
    out.hands = f.hands;
    out.held = [];
    return out;
  }
  return f;
}

// ---- as trip legs ------------------------------------------------------------------------------------------------

// The fire part of a pastime at its stop `at` (the supply chest): lighting (a `light` leg that ends as the kindling
// catches, then the matches put away) or, the fire already burning, the lid opened alone. Both end kneeling at the
// chest, the lid open, the hands free.
export function fireLegs(light: boolean, at: number): Work[] {
  const g = (c: TripCtx): Lighting => ({ ch: c.spots[at], fp: fireOf(c.spots[at]) });
  if (!light) return [{ kind: "open", at, dur: L.open, frame: (c, lt) => openFrame(g(c), lt) }];
  return [
    { kind: "light", at, dur: L.catch, frame: (c, lt) => lightFrame(g(c), lt) },
    { kind: "matches", at, dur: L.total - L.catch, frame: (c, lt) => lightFrame(g(c), L.catch + lt) },
  ];
}

export function fireSpan(light: boolean): number {
  return light ? L.total : L.open;
}

// What the fire part left at its time `t`: the kindling in the hand, laid in the pit (caught or not), the matchbox in
// the hand, a match in the hand (and which), and whether the body is at the pit.
export type FireState = { kindling: boolean; laid: boolean; caught: boolean; box: boolean; match: string | null; atPit: boolean; t: number };

export function fireState(light: boolean, t: number): FireState {
  if (!light) return { kindling: false, laid: false, caught: false, box: false, match: null, atPit: false, t };
  const match = t >= T.match && t < T.dropped ? (t < T.lit ? "kamp.match" : t < T.spent ? "kamp.match.lit" : "kamp.match.spent") : null;
  const atPit = t >= at(L.turn, 0.35) && t < L.back[0];
  return { kindling: t >= T.kindling && t < T.laid, laid: t >= T.laid && t < L.burnOut[1], caught: t >= L.catch, box: t >= T.box && t < T.boxBack, match, atPit, t };
}

// A cut in the fire part: whatever is in hand goes back. A match is dropped into the pit; an unlit bundle laid in the
// pit is picked up again (a caught one burns on); the engram gets up off the pit's wall, back to the chest, the
// bundle and the matchbox onto the tray, the lid down, and up off the knee.
export const FIRE_TIDY = {
  ease: 0.7,
  drop: [0, 0.6] as Band,
  pickUp: [0.5, 1.5] as Band,
  rise: [1.4, 2.2] as Band,
  back: [2.2, 3.4] as Band,
  kneel: [3.4, 4.2] as Band,
  kindling: [4.2, 5.4] as Band,
  box: [5.4, 6.6] as Band,
  lid: [6.6, 7.8] as Band,
  up: [8.2, 9.0] as Band,
  total: 9.0,
};

function tidyBody(g: Lighting, st: FireState, lt: number, t: number): Frame {
  const X = FIRE_TIDY;
  const ch = g.ch;
  const p = pitOf(g);
  const k = (b: Band) => inBand(lt, b);
  // Bowed to the tray, and a little further over the chest to take the standing lid at its top.
  const bow = L.bow * bump(lt, [X.kneel[0] + 0.2, X.kneel[1] + 0.2], [X.lid[1] - 0.2, X.up[1] - 0.2]) + 0.16 * bump(lt, [X.lid[0] - 0.6, X.lid[0]], [X.lid[0] + 0.2, X.lid[1]]);
  let f: Frame;
  if (st.atPit && lt < X.back[1]) {
    if (lt < X.rise[1]) f = kneelingBoth(p.kneel, p.heading, 1 - smooth(k(X.rise)), L.over * (1 - smooth(clamp01((lt - X.rise[0] + 0.3) / 0.9))), t);
    else f = stepTo(p.kneel, p.heading, ch.stand, ch.look, k(X.back), t);
  } else if (st.atPit || lt >= X.kneel[0]) {
    const down = lt < X.up[0] ? (st.atPit ? smooth(k(X.kneel)) : 1) : 1 - smooth(k(X.up));
    f = kneeling(ch.stand, ch.look, down, KNEEL.lean + bow, t);
  } else {
    // Not at the pit: wherever the lighting stood, to the chest and down on the knee there.
    const from = lightBody(g, st.t);
    const there = kneeling(ch.stand, ch.look, 1, KNEEL.lean, t);
    f = blend(from, there, smooth(clamp01(lt / X.kneel[0])));
  }
  // Ease out of exactly where the cut found the body.
  if (lt < X.ease) f = blend(lightBody(g, st.t), f, smooth(lt / X.ease));
  return f;
}

export function fireTidy(g: Lighting, st: FireState, from: Frame | null, lt: number, t: number): Frame {
  const X = FIRE_TIDY;
  const s = stockPoses(g);
  const p = pitOf(g);
  const f = tidyBody(g, st, lt, t);
  const rest = { R: restHand(f, "R"), L: restHand(f, "L") };
  const held: Held[] = [];
  const handAt = (side: "L" | "R"): Vec3 | null => {
    const h = from?.hands[side];
    return h && h.w > 0.01 ? [h.p[0], h.p[1] + (from?.rootY ?? 0), h.p[2]] : null;
  };
  const kin = st.kindling || (st.laid && !st.caught);
  // The bundle: in hand (or picked up again from the pit) to the carry, carried back, laid on the tray.
  const kinPose = (tt: number): Pose => {
    const carry = carryKindling(f);
    if (st.laid && tt < X.pickUp[1]) return tt < at(X.pickUp, 0.6) ? p.nest : mixPose(p.nest, carry, (tt - at(X.pickUp, 0.6)) / (0.4 * (X.pickUp[1] - X.pickUp[0])), 0.04);
    if (tt < X.kindling[0]) return st.laid ? carry : mixPose(kindlingPose(g, lightBody(g, st.t), st.t), carry, clamp01(tt / 0.8));
    return mixPose(carry, s.kindling, Math.min(1, inBand(tt, X.kindling) / 0.75), 0.04);
  };
  const boxP = (tt: number): Pose => {
    const carry = carryBox(f);
    if (tt < X.box[0]) return mixPose(boxPose(g, lightBody(g, st.t), st.t), carry, clamp01(tt / 0.8));
    return mixPose(carry, s.box, Math.min(1, inBand(tt, X.box) / 0.75), 0.04);
  };
  const lid0 = lidAt(st.t);
  const lid = (tt: number) => lid0 * (1 - smooth(Math.min(1, inBand(tt, X.lid) / 0.7)));
  const fromR = handAt("R");
  const fromL = handAt("L");
  const R: Key[] = [];
  if (fromR) R.push({ at: 0, ease: 0, to: () => fromR });
  if (st.match) R.push({ at: X.drop[0], ease: 0, to: () => fromR });
  if (kin) R.push({ at: st.laid ? X.pickUp[0] : 0, ease: st.laid ? 0.5 : 0.4, to: (tt) => onPose(kinPose(tt), GRIP.kindling) });
  if (kin) R.push({ at: X.kindling[1] - 0.15, ease: 1.2, to: () => null });
  else if (fromR) R.push({ at: st.match ? X.drop[1] - 0.1 : 0, ease: 0.8, to: () => null });
  if (lid0 > 0.01) {
    R.push({ at: X.lid[0] - 1.0, ease: 1.0, to: (tt) => lidHand(g.ch, CHEST_LID, lid(tt)) });
    R.push({ at: at(X.lid, 0.7), ease: 1.0, to: () => null });
  }
  const Lk: Key[] = [];
  if (st.box) {
    // From where the cut found the hand (the box already in it), as the right hand does: started from rest at weight
    // 0, the arm dropped and swept back up past the shoulder to the box, the elbow flipping on the way
    // (kamp_guitar.light cut at 4.8 m/s: the forearm 0.14 m in one frame).
    if (fromL) Lk.push({ at: 0, ease: 0, to: () => fromL });
    Lk.push({ at: 0, ease: 0.3, to: (tt) => onPose(boxP(tt), GRIP.box) });
    Lk.push({ at: X.box[1] - 0.15, ease: 1.2, to: () => null });
  } else if (fromL) {
    Lk.push({ at: 0, ease: 0, to: () => fromL });
    Lk.push({ at: 0, ease: 0.8, to: () => null });
  }
  const r = track(R, rest.R, lt);
  const l = track(Lk, rest.L, lt);
  reach(f, "R", r.p, r.w);
  reach(f, "L", l.p, l.w);
  // A match in hand: let go over the pit, lost in the ash.
  if (st.match) {
    const fall = clamp01(lt / 0.4);
    const gone = smooth(clamp01((lt - 0.4) / 0.4));
    const a = matchHand(g, lightBody(g, st.t), st.t);
    const b = onPose(p.nest, [-0.02, -0.03, 0.09]);
    const pos: Vec3 = [a[0] + (b[0] - a[0]) * fall, a[1] + (b[1] - a[1]) * fall, a[2] + (b[2] - a[2]) * fall];
    const q = matchQuat(f.heading, matchTilt(st.t)).slerp(matchQuat(f.heading, Math.PI / 2), fall);
    if (gone < 1) held.push(heldPose(st.match, null, poseBy(pos, GRIP.match, q), f.heading, 1 - gone));
  }
  if (kin) {
    const o = 1 - cross(lt, at(X.kindling, 0.75));
    const inHand = st.kindling || lt >= at(X.pickUp, 0.5);
    if (o > 0.001) held.push(heldPose("kamp.kindling", inHand ? "R" : null, kinPose(lt), f.heading, o));
  } else if (st.laid) {
    const left = 1 - smooth(clamp01((lt + Math.max(0, st.t - L.burnOut[0])) / (L.burnOut[1] - L.burnOut[0])));
    if (left > 0.001) held.push(heldPose("kamp.kindling.burning", null, p.nest, f.heading, left));
  }
  if (st.box) {
    const o = 1 - cross(lt, at(X.box, 0.75));
    if (o > 0.001) held.push(heldPose("kamp.matchbox", "L", boxP(lt), f.heading, o));
  }
  f.held = held;
  return f;
}

// The chest through a cut's tidy-up (FIRE_TIDY), for its fx.
export function chestTidy(st: FireState, lt: number): { lid: number; kindling: number; box: number } {
  const X = FIRE_TIDY;
  const lid0 = lidAt(st.t);
  const was = chestLight(st.t);
  const kin = st.kindling || (st.laid && !st.caught);
  return {
    lid: lid0 * (1 - smooth(Math.min(1, inBand(lt, X.lid) / 0.7))),
    kindling: kin ? cross(lt, at(X.kindling, 0.75)) : was.kindling,
    box: st.box ? cross(lt, at(X.box, 0.75)) : was.box,
  };
}

// ---- the chairs at the fire ----------------------------------------------------------------------------------------

// The two chairs at the fire (the server's kamp.rs at_fire, FIRE_REACH): the fire pastimes are had only there.
export const FIRE_REACH = 1.6;
export const FIRE_PASTIMES = ["kamp_marshmallow", "kamp_guitar"];

export function firePastime(move: string): boolean {
  return FIRE_PASTIMES.includes(move.split(".")[0]);
}

export function atFire(chair: Spot): boolean {
  const fire = nearestOf("kamp_fire", chair.pose);
  const c = fire.model(0, 0, 0);
  return Math.hypot(chair.pose.x - c[0], chair.pose.y - c[2]) <= FIRE_REACH + 1e-6;
}

// ---- a cut that ends at another stop (the guitar: its last stop is the guitar chest) -----------------------------

// Up out of where the cut found the lighting, for the trip's cut rise (it then walks to the chest, tidies there and
// walks on, trip.ts cut.via): the match dropped into the pit and an unlit bundle picked up again (as the tidy does),
// up off the knee or knees, the bundle and the matchbox held in the carry. It ends standing where it got up.
export function fireRise(g: Lighting, st: FireState, from: Frame | null, lt: number, t: number): Frame {
  const X = FIRE_TIDY;
  if (st.atPit) return fireTidy(g, st, from, Math.min(lt, X.rise[1]), t);
  const was = lightBody(g, st.t);
  const up = standing(was.x, was.y, was.heading, t);
  const f = blend(was, up, smooth(clamp01(lt / 1.2)));
  const held: Held[] = [];
  const k = smooth(clamp01(lt / 0.9));
  if (st.kindling) {
    const p = mixPose(kindlingPose(g, was, st.t), carryKindling(f), k, 0.03);
    reach(f, "R", onPose(p, GRIP.kindling), 1);
    held.push(heldPose("kamp.kindling", "R", p, f.heading));
  } else if (from?.hands.R && from.hands.R.w > 0.01) {
    const h = from.hands.R;
    reach(f, "R", mix3([h.p[0], h.p[1] + (from.rootY ?? 0), h.p[2]], restHand(f, "R"), k), h.w * (1 - k));
  }
  if (st.box) {
    const p = mixPose(boxPose(g, was, st.t), carryBox(f), k, 0.03);
    reach(f, "L", onPose(p, GRIP.box), 1);
    held.push(heldPose("kamp.matchbox", "L", p, f.heading));
  } else if (from?.hands.L && from.hands.L.w > 0.01) {
    const h = from.hands.L;
    reach(f, "L", mix3([h.p[0], h.p[1] + (from.rootY ?? 0), h.p[2]], restHand(f, "L"), k), h.w * (1 - k));
  }
  if (st.laid) {
    const left = 1 - smooth(clamp01((lt + Math.max(0, st.t - L.burnOut[0])) / (L.burnOut[1] - L.burnOut[0])));
    if (left > 0.001) held.push(heldPose("kamp.kindling.burning", null, pitOf(g).nest, f.heading, left));
  }
  f.held = held;
  return f;
}

// What the hands carry on the way from where it got up to the chest.
export function fireCarry(_g: Lighting, st: FireState, f: Frame): Frame {
  const held: Held[] = [];
  if (st.kindling || (st.laid && !st.caught)) {
    const p = carryKindling(f);
    reach(f, "R", onPose(p, GRIP.kindling), 1);
    held.push(heldPose("kamp.kindling", "R", p, f.heading));
  }
  if (st.box) {
    const p = carryBox(f);
    reach(f, "L", onPose(p, GRIP.box), 1);
    held.push(heldPose("kamp.matchbox", "L", p, f.heading));
  }
  f.held = held;
  return f;
}

// At the chest, standing: down on the knee, the bundle and the matchbox back on the tray together, the lid shut, up.
export const FIRE_BACK = { kneel: [0, 0.6] as Band, put: [0.6, 1.8] as Band, lid: [2.8, 3.8] as Band, up: [3.9, 4.7] as Band, dur: 4.7 };

export function fireBack(g: Lighting, st: FireState, lt: number, t: number): Frame {
  const B = FIRE_BACK;
  const ch = g.ch;
  const s = stockPoses(g);
  // Bowed to the tray for the put, back up after it; then, as for any shut, a little over the chest for the lid.
  const bow = L.bow * bump(lt, [0.1, 0.7], [B.put[1], B.put[1] + 0.8]) + 0.2 * bump(lt, [B.lid[0] - 1.0, B.lid[0] - 0.5], [B.lid[0] + 0.3, B.lid[1]]);
  const down = lt < B.up[0] ? smooth(inBand(lt, B.kneel)) : 1 - smooth(inBand(lt, B.up));
  const f = kneeling(ch.stand, ch.look, down, KNEEL.lean + bow, t);
  const rest = { R: restHand(f, "R"), L: restHand(f, "L") };
  const held: Held[] = [];
  const kin = st.kindling || (st.laid && !st.caught);
  const putAt = at(B.put, 0.75);
  const lid0 = lidAt(st.t);
  const lid = (tt: number) => lid0 * (1 - smooth(Math.min(1, inBand(tt, B.lid) / 0.7)));
  const kp = (tt: number) => mixPose(carryKindling(f), s.kindling, Math.min(1, inBand(tt, B.put) / 0.75), 0.04);
  const bp = (tt: number) => mixPose(carryBox(f), s.box, Math.min(1, inBand(tt, B.put) / 0.75), 0.04);
  const R: Key[] = [];
  if (kin) R.push({ at: 0, ease: 0, to: (tt) => onPose(kp(tt), GRIP.kindling) }, { at: putAt + 0.05, ease: 0.6, to: () => null });
  if (lid0 > 0.01) R.push({ at: B.lid[0] - 1.0, ease: 1.0, to: (tt) => lidHand(ch, CHEST_LID, lid(tt)) }, { at: at(B.lid, 0.7), ease: 0.8, to: () => null });
  const Lk: Key[] = st.box ? [{ at: 0, ease: 0, to: (tt) => onPose(bp(tt), GRIP.box) }, { at: putAt + 0.05, ease: 0.8, to: () => null }] : [];
  const r = track(R, rest.R, lt);
  const l = track(Lk, rest.L, lt);
  reach(f, "R", r.p, r.w);
  reach(f, "L", l.p, l.w);
  if (kin && 1 - cross(lt, putAt) > 0.001) held.push(heldPose("kamp.kindling", "R", kp(lt), f.heading, 1 - cross(lt, putAt)));
  if (st.box && 1 - cross(lt, putAt) > 0.001) held.push(heldPose("kamp.matchbox", "L", bp(lt), f.heading, 1 - cross(lt, putAt)));
  f.held = held;
  return f;
}

// The chest through a fire cut that ends elsewhere: nothing changes until the engram is back at the chest (`back` is
// the time from the cut, FIRE_BACK's lt there; below 0 before it).
export function chestBack(st: FireState, back: number): { lid: number; kindling: number; box: number } {
  const B = FIRE_BACK;
  const was = chestLight(st.t);
  const kin = st.kindling || (st.laid && !st.caught);
  const putAt = at(B.put, 0.75);
  const lid0 = lidAt(st.t);
  return {
    lid: back < 0 ? lid0 : lid0 * (1 - smooth(Math.min(1, inBand(back, B.lid) / 0.7))),
    kindling: kin ? (back < 0 ? 0 : cross(back, putAt)) : was.kindling,
    box: st.box ? (back < 0 ? 0 : cross(back, putAt)) : was.box,
  };
}
