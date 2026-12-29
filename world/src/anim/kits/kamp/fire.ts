import * as THREE from "three";
import type { Vec3 } from "../../../character/pose";
import { FIRE_STOCK } from "../../../station/kamp/fire-stock";
import type { Frame, Held } from "../../frame";
import { smooth } from "../../sequence";
import { nearestOf } from "../../spots";
import { restHand } from "../bar/common";
import { clamp01, plantedStep } from "../kit";
import { lookTo } from "../private/util";
import { pivot } from "../salon/common";
import type { Spot } from "../types";
import { CHEST_LID, heldPose, kneeling, lidHand, mixPose, onPose, poseBy, poseOf, KNEEL, type Pose } from "./chest";
import { D, mix3, reach } from "./geo";
import type { TripCtx, Work } from "./trip";

// Lighting the campfire (the owner's decision of 29 Dec: the engram lights it with matches and kindling from the
// chest). Kneeling at the supply chest it lifts the lid, takes the kindling bundle in the right hand and the matchbox
// in the left, gets up, turns round and kneels at the pit's edge; lays the bundle against the near side of the laid
// logs, takes a match out of the box, strikes it on the box's strip, holds the flame to the bundle until it catches,
// shakes the match out and drops it in the pit; then back to the chest, where the matchbox goes back on the tray.
// The bundle burns down while the fire takes (the camp scene's flames, from the server's lit_at: the end of this
// move's `light` leg is the moment the kindling catches, kamp.rs light_ms).

export const LIGHT = {
  kneel0: [0, 1.0],
  lidUp: [1.0, 1.8],
  takeK: [1.8, 2.5],
  takeM: [2.5, 3.1],
  turn: [3.1, 4.5],
  kneel1: [4.5, 5.3],
  lay: [5.3, 6.1],
  pick: [6.1, 6.7],
  strike: [6.7, 7.1],
  hold: [7.1, 8.2],
  catch: 8.0,
  shake: [8.2, 8.8],
  turn2: [8.8, 10.2],
  kneel2: [10.2, 11.0],
  putM: [11.0, 11.7],
  total: 11.7,
  // Opening the lid alone (the fire already burns): kneel, lift.
  open: 1.8,
  handover: 0.15,
  burnOut: [9.0, 11.0],
  // The lid is lifted to `lift` by hand, then swings on to its stop by itself.
  lift: 1.0,
  // Where the bundle is laid: the pit's model frame, against the near side of the laid logs.
  nest: { at: [0, D.fire.ash + 0.002, 0.36] as Vec3, rot: [0, 0, 0] as Vec3 },
} as const;

const L = LIGHT;
const OPEN = D.chest.open;

type Band = readonly [number, number];

function inBand(t: number, b: Band): number {
  return clamp01((t - b[0]) / (b[1] - b[0]));
}

// A crossfade centred on `at` (the hand is closed on the piece, or the piece changes state there).
export function cross(t: number, at: number): number {
  return clamp01((t - (at - L.handover / 2)) / L.handover);
}

// The chest's lid through the lighting (or the opening alone), for the frames and the chest's fx.
export function lidAt(t: number): number {
  if (t < L.lidUp[0]) return 0;
  if (t < L.lidUp[1]) return L.lift * smooth(inBand(t, L.lidUp));
  return L.lift + (OPEN - L.lift) * smooth(clamp01((t - L.lidUp[1]) / 0.4));
}

export function fireOf(chest: Spot): Spot {
  return nearestOf("kamp_fire", chest.stand);
}

const KB = FIRE_STOCK.kindling;
const MB = FIRE_STOCK.matchbox;
const MT = FIRE_STOCK.match;

// The bundle is held by its tie, the box from above, the match by its butt.
const GRIP = { kindling: [0, KB.w * 2.6, 0] as Vec3, box: [0, MB.h + 0.012, 0] as Vec3, match: [0, 0.01, 0] as Vec3 };

export type Lighting = { ch: Spot; fp: Spot };

function stockPoses(g: Lighting): { box: Pose; kindling: Pose; nest: Pose } {
  return { box: poseOf(g.ch, D.chest.matchbox), kindling: poseOf(g.ch, D.chest.kindling), nest: poseOf(g.fp, L.nest) };
}

// Held in front of the kneeling or standing body: the bundle low in the right hand, the box in the left.
function carryPoses(f: Frame, g: Lighting): { kindling: Pose; box: Pose } {
  const s = stockPoses(g);
  const yaw = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), f.heading);
  const kh = withBody(f, -0.16, 0.86 + (f.body.hips[1] ?? 0) * 0.6, 0.22);
  const bh = withBody(f, 0.16, 0.86 + (f.body.hips[1] ?? 0) * 0.6, 0.2);
  void s;
  return { kindling: poseBy(kh, GRIP.kindling, yaw), box: poseBy(bh, GRIP.box, yaw.clone()) };
}

function withBody(f: Pick<Frame, "x" | "y" | "heading">, left: number, up: number, fwd: number): Vec3 {
  const c = Math.cos(f.heading);
  const s = Math.sin(f.heading);
  return [f.x + left * c + fwd * s, up, f.y - left * s + fwd * c];
}

// The body through the lighting: kneeling at the chest, turning round to the pit, kneeling there, and back.
function lightBody(g: Lighting, t: number): Frame {
  const ch = g.ch;
  const fp = g.fp;
  const k = (b: Band) => inBand(t, b);
  if (t < L.kneel0[1]) return kneeling(ch.stand, ch.look, smooth(k(L.kneel0)), KNEEL.lean, t);
  if (t < L.turn[0]) return kneeling(ch.stand, ch.look, 1, KNEEL.lean, t);
  if (t < L.turn[1]) return turning(ch.stand, ch.look, fp.stand, fp.look, k(L.turn), t);
  if (t < L.kneel1[1]) return kneeling(fp.stand, fp.look, smooth(k(L.kneel1)), KNEEL.lean + 0.3, t);
  if (t < L.turn2[0]) return kneeling(fp.stand, fp.look, 1, KNEEL.lean + 0.3, t);
  if (t < L.turn2[1]) return turning(fp.stand, fp.look, ch.stand, ch.look, k(L.turn2), t, true);
  if (t < L.kneel2[1]) return kneeling(ch.stand, ch.look, smooth(k(L.kneel2)), KNEEL.lean, t);
  return kneeling(ch.stand, ch.look, 1, KNEEL.lean, t);
}

// Up off the knee, a turn and a couple of planted steps to the next stand (`down`: the last part kneels there already
// handled by the caller).
function turning(a: { x: number; y: number }, ha: number, b: { x: number; y: number }, hb: number, q: number, t: number, back = false): Frame {
  void back;
  const up = 0.35;
  if (q < up) return kneeling(a, ha, 1 - smooth(q / up), KNEEL.lean + (back ? 0.3 : 0) * (1 - q / up), t);
  const s = (q - up) / (1 - up);
  const from = kneeling(a, ha, 0, 0, t);
  const to = kneeling(b, hb, 0, 0, t);
  const turned = pivot({ ...from }, ha, hb, s);
  const stepped = plantedStep({ ...turned, heading: hb }, to, s);
  stepped.heading = turned.heading;
  return stepped;
}

// The lighting at `t` (0..LIGHT.total): body, hands, the chest's stock in the hands, the bundle in the pit, the match.
export function lightFrame(g: Lighting, t: number): Frame {
  const f = lightBody(g, t);
  const s = stockPoses(g);
  const carry = carryPoses(f, g);
  const rest = { R: restHand(f, "R"), L: restHand(f, "L") };
  const held: Held[] = [];
  let R: Vec3 | null = null;
  let Lh: Vec3 | null = null;
  let wR = 1;
  let wL = 1;
  const k = (b: Band) => inBand(t, b);
  const lid = lidAt(t);
  // The right hand: the lid, the bundle, the match.
  if (t < L.lidUp[0]) R = null;
  else if (t < L.lidUp[1]) {
    const q = k(L.lidUp);
    R = q < 0.3 ? mix3(rest.R, lidHand(g.ch, CHEST_LID, 0), q / 0.3, 0.04) : lidHand(g.ch, CHEST_LID, lid);
    wR = smooth(q / 0.3);
  } else if (t < L.takeK[1]) {
    const q = k(L.takeK);
    const grip = onPose(s.kindling, GRIP.kindling);
    R = mix3(lidHand(g.ch, CHEST_LID, L.lift), grip, Math.min(1, q / 0.7), 0.04);
    const o = cross(t, L.takeK[0] + 0.7 * (L.takeK[1] - L.takeK[0]) + 0.05);
    if (o > 0) held.push(heldPose("kamp.kindling", "R", s.kindling, f.heading, o));
  } else if (t < L.lay[0]) {
    // In the hand from the tray, carried through the turn.
    const q = t < L.takeM[1] ? k(L.takeM) : 1;
    const p = mixPose(s.kindling, carry.kindling, q, 0.05);
    R = onPose(p, GRIP.kindling);
    held.push(heldPose("kamp.kindling", "R", p, f.heading));
  } else if (t < L.lay[1]) {
    // Laid in the pit: in the hand until it rests there, then the hand lets go (the laid bundle is drawn below).
    const q = k(L.lay);
    const p = mixPose(carry.kindling, s.nest, Math.min(1, q / 0.75), 0.05);
    R = onPose(p, GRIP.kindling);
    wR = 1 - smooth((q - 0.85) / 0.15);
    if (q < 0.75) held.push(heldPose("kamp.kindling", "R", p, f.heading));
  } else if (t < L.pick[1]) {
    // A match out of the box held in the left hand.
    const q = k(L.pick);
    const box = boxHeld(f, g, t);
    const inside = onPose(box, [MB.w * 0.3, MB.h * 0.6, 0]);
    const out = onPose(box, [MB.w * 0.3, MB.h + 0.05, 0.02]);
    R = q < 0.5 ? mix3(rest.R, inside, q / 0.5, 0.03) : mix3(inside, out, (q - 0.5) / 0.5);
    wR = smooth(q / 0.3);
    if (q > 0.5) held.push(matchHeld(f, R, "kamp.match", 1, 0.2));
  } else if (t < L.strike[1]) {
    // Struck along the strip on the box's near side.
    const q = k(L.strike);
    const box = boxHeld(f, g, t);
    const a = onPose(box, [-MB.w * 0.45, MB.h * 0.5, MB.d / 2 + 0.012]);
    const b = onPose(box, [MB.w * 0.45, MB.h * 0.5, MB.d / 2 + 0.012]);
    R = q < 0.3 ? mix3(onPose(box, [MB.w * 0.3, MB.h + 0.05, 0.02]), a, q / 0.3) : mix3(a, b, (q - 0.3) / 0.7);
    const lit = cross(t, L.strike[0] + 0.75 * (L.strike[1] - L.strike[0]));
    if (lit < 1) held.push(matchHeld(f, R, "kamp.match", 1 - lit, 1.2));
    if (lit > 0) held.push(matchHeld(f, R, "kamp.match.lit", lit, 1.2));
  } else if (t < L.hold[1]) {
    // The flame to the bundle's near end until it catches.
    const q = k(L.hold);
    const to = onPose(s.nest, [-KB.len * 0.3, KB.w * 2, 0.03]);
    const tip = matchTipFrom(to, f.heading);
    const from = onPose(boxHeld(f, g, L.strike[1]), [MB.w * 0.45, MB.h * 0.5, MB.d / 2 + 0.012]);
    R = mix3(from, tip, Math.min(1, q / 0.45), 0.04);
    held.push(matchHeld(f, R, "kamp.match.lit", 1, 1.6));
  } else if (t < L.shake[1]) {
    // Shaken out (lit to spent) and dropped into the pit, where it falls among the ash.
    const q = k(L.shake);
    const tip = matchTipFrom(onPose(s.nest, [-KB.len * 0.3, KB.w * 2, 0.03]), f.heading);
    const shake: Vec3 = [0, 0.03 * Math.sin(q * Math.PI * 8) * (1 - q), 0];
    R = [tip[0] + shake[0], tip[1] + 0.06 * Math.min(1, q * 2) + shake[1], tip[2]];
    wR = 1 - smooth((q - 0.7) / 0.3);
    const spent = cross(t, L.shake[0] + 0.25 * (L.shake[1] - L.shake[0]));
    if (q < 0.6) {
      if (spent < 1) held.push(matchHeld(f, R, "kamp.match.lit", 1 - spent, 1.6));
      if (spent > 0) held.push(matchHeld(f, R, "kamp.match.spent", spent, 1.6));
    } else {
      // Let go over the pit: it drops onto the ash and is lost in it.
      const drop = (q - 0.6) / 0.4;
      const at = onPose(s.nest, [-0.05, 0.01 + 0.08 * (1 - drop * drop), 0.06]);
      const pose = poseBy(at, [0, 0, 0], new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 2));
      held.push(heldPose("kamp.match.spent", null, pose, f.heading, 1 - smooth(clamp01((drop - 0.6) / 0.4))));
    }
  }
  // The bundle in the pit once laid: unlit, then catching, then burning down as the fire takes.
  if (t >= L.lay[0] + 0.75 * (L.lay[1] - L.lay[0]) && t < L.burnOut[1]) {
    const caught = cross(t, L.catch);
    const gone = smooth(clamp01((t - L.burnOut[0]) / (L.burnOut[1] - L.burnOut[0])));
    if (caught < 1) held.push(heldPose("kamp.kindling", null, s.nest, f.heading, 1 - caught));
    if (caught > 0 && gone < 1) held.push(heldPose("kamp.kindling.burning", null, s.nest, f.heading, caught * (1 - gone)));
  }
  // The left hand: the matchbox, from the tray to the strike and back to the tray.
  if (t < L.takeM[0]) Lh = null;
  else if (t < L.takeM[1]) {
    const q = k(L.takeM);
    const grip = onPose(s.box, GRIP.box);
    Lh = q < 0.6 ? mix3(rest.L, grip, q / 0.6, 0.04) : grip;
    wL = smooth(q / 0.3);
    const o = cross(t, L.takeM[0] + 0.62 * (L.takeM[1] - L.takeM[0]));
    if (o > 0) held.push(heldPose("kamp.matchbox", "L", s.box, f.heading, o));
  } else if (t < L.putM[1]) {
    const box = boxHeld(f, g, t);
    Lh = onPose(box, GRIP.box);
    let o = 1;
    if (t >= L.putM[0]) {
      const q = k(L.putM);
      o = 1 - cross(t, L.putM[0] + 0.75 * (L.putM[1] - L.putM[0]));
      wL = 1 - smooth((q - 0.85) / 0.15);
    }
    if (o > 0) held.push(heldPose("kamp.matchbox", "L", box, f.heading, o));
  }
  reach(f, "R", R, R ? wR : 0);
  reach(f, "L", Lh, Lh ? wL : 0);
  const at = t < L.turn[0] || t >= L.turn2[1] ? onPose(s.kindling, [0, 0, 0]) : onPose(s.nest, [0, 0.05, 0]);
  lookTo(f, at, 0.6);
  f.held = held;
  return f;
}

// The matchbox's pose in the left hand at `t`: from the tray, carried, held up for the match and the strike, and
// back down to the tray.
function boxHeld(f: Frame, g: Lighting, t: number): Pose {
  const s = stockPoses(g);
  const carry = carryPoses(f, g).box;
  const yaw = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), f.heading);
  const up = poseBy(withBody(f, 0.12, 0.66, 0.3), GRIP.box, yaw);
  if (t < L.takeM[1]) return mixPose(s.box, carry, inBand(t, L.takeM), 0.04);
  if (t < L.pick[0]) return carry;
  if (t < L.pick[0] + 0.3) return mixPose(carry, up, (t - L.pick[0]) / 0.3);
  if (t < L.hold[0]) return up;
  if (t < L.hold[0] + 0.4) return mixPose(up, carry, (t - L.hold[0]) / 0.4);
  if (t < L.putM[0]) return carry;
  return mixPose(carry, s.box, Math.min(1, inBand(t, L.putM) / 0.75), 0.04);
}

// A match in the right hand, pinched near its butt, pointing ahead and up by `tilt` from straight up.
function matchQuat(heading: number, tilt: number): THREE.Quaternion {
  return new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), heading).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), tilt));
}

function matchHeld(f: Frame, hand: Vec3, kind: string, opacity: number, tilt: number): Held {
  return heldPose(kind, "R", poseBy(hand, GRIP.match, matchQuat(f.heading, tilt)), f.heading, opacity);
}

// Where the hand is when the match's head is at `head`.
function matchTipFrom(head: Vec3, heading: number): Vec3 {
  const q = matchQuat(heading, 1.6);
  const v = new THREE.Vector3(0, MT.len + MT.head * 0.5 - GRIP.match[1], 0).applyQuaternion(q);
  return [head[0] - v.x, head[1] - v.y, head[2] - v.z];
}

// The chest's stock through the lighting, for its fx: the lid, the kindling and the matchbox on the tray (1 there).
export function chestLight(t: number): { lid: number; kindling: number; box: number } {
  const take = L.takeK[0] + 0.7 * (L.takeK[1] - L.takeK[0]) + 0.05;
  const takeM = L.takeM[0] + 0.62 * (L.takeM[1] - L.takeM[0]);
  const putM = L.putM[0] + 0.75 * (L.putM[1] - L.putM[0]);
  return { lid: lidAt(t), kindling: 1 - cross(t, take), box: 1 - cross(t, takeM) + cross(t, putM) };
}

// Opening the lid alone (no lighting): kneel at the chest and lift it.
export function openFrame(g: Lighting, t: number): Frame {
  const f = lightBody(g, Math.min(t, L.open));
  const rest = restHand(f, "R");
  if (t >= L.lidUp[0]) {
    const q = inBand(t, L.lidUp);
    const lid = lidAt(t);
    reach(f, "R", q < 0.3 ? mix3(rest, lidHand(g.ch, CHEST_LID, 0), q / 0.3, 0.04) : lidHand(g.ch, CHEST_LID, Math.min(lid, L.lift)), q >= 1 ? 1 - smooth(clamp01((t - L.lidUp[1]) / 0.4)) : smooth(q / 0.3));
  }
  lookTo(f, onPose(stockPoses(g).kindling, [0, 0, 0]), 0.5);
  f.held = [];
  return f;
}

export const LIGHT_SPAN = { light: L.catch, rest: L.total - L.catch };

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

// What a stop in the fire part left: the kindling in the hand (not yet laid), laid in the pit, the matchbox in the
// hand, a match in the hand (and which), and where the body was (at the pit or at the chest).
export type FireState = { kindling: boolean; laid: boolean; caught: boolean; box: boolean; match: string | null; atPit: boolean; t: number };

export function fireState(light: boolean, t: number): FireState {
  if (!light) return { kindling: false, laid: false, caught: false, box: false, match: null, atPit: false, t };
  const take = L.takeK[0] + 0.7 * (L.takeK[1] - L.takeK[0]) + 0.05;
  const laid = L.lay[0] + 0.75 * (L.lay[1] - L.lay[0]);
  const takeM = L.takeM[0] + 0.62 * (L.takeM[1] - L.takeM[0]);
  const putM = L.putM[0] + 0.75 * (L.putM[1] - L.putM[0]);
  const pick = L.pick[0] + 0.5 * (L.pick[1] - L.pick[0]);
  const lit = L.strike[0] + 0.75 * (L.strike[1] - L.strike[0]);
  const spent = L.shake[0] + 0.25 * (L.shake[1] - L.shake[0]);
  const dropped = L.shake[0] + 0.6 * (L.shake[1] - L.shake[0]);
  const match = t >= pick && t < dropped ? (t < lit ? "kamp.match" : t < spent ? "kamp.match.lit" : "kamp.match.spent") : null;
  const atPit = t >= L.turn[0] + 0.5 * (L.turn[1] - L.turn[0]) && t < L.turn2[0] + 0.5 * (L.turn2[1] - L.turn2[0]);
  return { kindling: t >= take && t < laid, laid: t >= laid && t < L.burnOut[1], caught: t >= L.catch, box: t >= takeM && t < putM, match, atPit, t };
}

// A cut in the fire part: whatever is in hand goes back (a match into the pit first, the kindling and the matchbox
// onto the tray), the lid comes down, and the engram gets up: TIDY's bands, the chest's fx reads the same.
export const FIRE_TIDY = { drop: [0, 0.6] as Band, back: [0.6, 2.0] as Band, kindling: [2.0, 2.7] as Band, box: [2.7, 3.4] as Band, lid: [3.4, 4.3] as Band, up: [4.3, 5.1] as Band, total: 5.1 };

export function fireTidy(g: Lighting, st: FireState, from: Frame | null, lt: number, t: number): Frame {
  const T = FIRE_TIDY;
  const s = stockPoses(g);
  const ch = g.ch;
  const k = (b: Band) => inBand(lt, b);
  // The body: back from wherever it was to kneel at the chest, then up at the end.
  let f: Frame;
  if (lt < T.back[1] && st.atPit) {
    if (lt < T.drop[1]) f = kneeling(g.fp.stand, g.fp.look, 1, KNEEL.lean + 0.3, t);
    else {
      const q = k(T.back);
      f = q < 0.8 ? turning(g.fp.stand, g.fp.look, ch.stand, ch.look, q / 0.8, t, true) : kneeling(ch.stand, ch.look, smooth((q - 0.8) / 0.2), KNEEL.lean, t);
    }
  } else if (lt < T.up[0]) {
    const was = from ? Math.hypot(from.x - ch.stand.x, from.y - ch.stand.y) : 0;
    const there = from && was > 0.02 ? kneeling({ x: from.x, y: from.y }, from.heading, 0, 0, t) : null;
    const down = kneeling(ch.stand, ch.look, smooth(clamp01(lt / 0.8)), KNEEL.lean, t);
    f = there && lt < 0.8 ? plantedStep({ ...there, heading: ch.look }, down, lt / 0.8) : down;
  } else f = kneeling(ch.stand, ch.look, 1 - smooth(k(T.up)), KNEEL.lean, t);
  const rest = { R: restHand(f, "R"), L: restHand(f, "L") };
  const held: Held[] = [];
  const handOf = (side: "L" | "R"): Vec3 => {
    const h = from?.hands[side];
    return h ? [h.p[0], h.p[1] + (from?.rootY ?? 0), h.p[2]] : rest[side];
  };
  let R: Vec3 | null = null;
  let Lh: Vec3 | null = null;
  let wR = 0;
  let wL = 0;
  // A match in hand is dropped into the pit and lost in the ash.
  if (st.match && lt < T.drop[1]) {
    const q = k(T.drop);
    const fromAt = from?.held.find((h) => h.kind === st.match)?.at ?? handOf("R");
    const at = mix3(fromAt, onPose(s.nest, [-0.05, 0.01, 0.06]), q);
    const pose = poseBy(at, [0, 0, 0], new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), (Math.PI / 2) * q));
    held.push(heldPose(st.match, null, pose, f.heading, 1 - smooth(clamp01((q - 0.6) / 0.4))));
    R = handOf("R");
    wR = 1 - smooth(q);
  }
  // The kindling back on the tray (or, laid, it burns down or is left as it lies, fading into the ash).
  if (st.kindling) {
    const q = k(T.kindling);
    const p0 = from?.held.find((h) => h.kind === "kamp.kindling") ? carryPoses(f, g).kindling : carryPoses(f, g).kindling;
    const p = lt < T.kindling[0] ? p0 : mixPose(p0, s.kindling, Math.min(1, q / 0.75), 0.04);
    R = onPose(p, GRIP.kindling);
    wR = lt < T.kindling[0] ? Math.min(1, lt / 0.4) : 1 - smooth((q - 0.85) / 0.15);
    const o = lt < T.kindling[0] ? 1 : 1 - cross(lt, T.kindling[0] + 0.75 * (T.kindling[1] - T.kindling[0]));
    if (o > 0) held.push(heldPose("kamp.kindling", "R", p, f.heading, o));
  }
  if (st.laid) {
    const gone = 1 - smooth(clamp01(lt / 1.2));
    if (gone > 0) held.push(heldPose(st.caught ? "kamp.kindling.burning" : "kamp.kindling", null, s.nest, f.heading, gone));
  }
  if (st.box) {
    const q = k(T.box);
    const carry = carryPoses(f, g).box;
    const p = lt < T.box[0] ? carry : mixPose(carry, s.box, Math.min(1, q / 0.75), 0.04);
    Lh = onPose(p, GRIP.box);
    wL = lt < T.box[0] ? Math.min(1, lt / 0.4) : 1 - smooth((q - 0.85) / 0.15);
    const o = lt < T.box[0] ? 1 : 1 - cross(lt, T.box[0] + 0.75 * (T.box[1] - T.box[0]));
    if (o > 0) held.push(heldPose("kamp.matchbox", "L", p, f.heading, o));
  }
  const lid0 = lidAt(st.t);
  if (lid0 > 0.01 && lt >= T.lid[0] - 0.2 && lt < T.lid[1] + 0.3) {
    const q = k(T.lid);
    const angle = lid0 * (1 - smooth(q));
    const into = clamp01((lt - (T.lid[0] - 0.2)) / 0.2);
    R = lidHand(g.ch, CHEST_LID, Math.min(angle, Math.max(L.lift, angle)));
    wR = Math.min(into, 1 - smooth(clamp01((lt - T.lid[1]) / 0.3)));
  }
  // Hands not given a job ease from where the stop left them to rest.
  if (!R && from?.hands.R) {
    R = mix3(handOf("R"), rest.R, clamp01(lt / 0.5));
    wR = 1 - smooth(clamp01((lt - 0.3) / 0.3));
  }
  if (!Lh && from?.hands.L) {
    Lh = mix3(handOf("L"), rest.L, clamp01(lt / 0.5));
    wL = 1 - smooth(clamp01((lt - 0.3) / 0.3));
  }
  reach(f, "R", R, R ? wR : 0);
  reach(f, "L", Lh, Lh ? wL : 0);
  f.held = held;
  return f;
}

// The chest through a cut's tidy-up (FIRE_TIDY), for its fx.
export function chestTidy(st: FireState, lt: number): { lid: number; kindling: number; box: number } {
  const T = FIRE_TIDY;
  const lid0 = lidAt(st.t);
  const back = (on: boolean, b: Band) => (on ? cross(lt, b[0] + 0.75 * (b[1] - b[0])) : 1);
  return {
    lid: lid0 * (1 - smooth(inBand(lt, T.lid))),
    kindling: st.kindling ? back(true, T.kindling) : chestLight(st.t).kindling,
    box: st.box ? back(true, T.box) : chestLight(st.t).box,
  };
}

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
