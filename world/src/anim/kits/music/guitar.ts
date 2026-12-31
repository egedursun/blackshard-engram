import * as THREE from "three";
import type { Vec3 } from "../../../character/pose";
import { GUITAR, guitarOnStand, guitarPoint, itemPoint } from "../../../items/music";
import { blend, toWorld, type Frame, type Held } from "../../frame";
import { align, bodyRot } from "../../face";
import { nudge } from "../../stance";
import { smooth } from "../../sequence";
import { clamp01, lerp3, seated, spotOf, standing, stepBetween, type Seat } from "../kit";
import { sitDown, standUp, show } from "../salon/common";
import type { Ctx, FxState, Info, Kit, Live, MoveDef, Phase, Spot } from "../types";
import { arc, easeHands, sway, track } from "./common";
import { SCORES, barBeats, beatAt, loopSeconds } from "./score";

export const GUITAR_MOVE = {
  enter: 5.6,
  exit: 4.8,
  marks: { walk: 0.2, grab: 0.36, carry: 0.56, sit: 0.84 },
  front: 0.5,
  standFront: 0.38,
  hold: 1,
  bend: { spine: 0.42, chest: 0.16, head: -0.24 },
  lap: { x: -0.05, y: 0.11, z: 0.25, up: 0.24, back: 0.2, yaw: 0.12 },
  carry: { x: 0.0, y: 0.98, z: 0.32 },
  strum: { across: 0.055, out: 0.035, wrist: 0.55 },
  fret: { behind: -0.028, below: -0.012 },
  lean: 0.08,
  sway: 0.03,
  elbow: { L: [0.9, -0.7, -0.1] as Vec3, R: [-0.7, -0.8, -0.1] as Vec3 },
};

const score = SCORES.guitar;

export type Pose = { at: Vec3; quat: THREE.Quaternion };

function chairSeat(s: Spot): Seat {
  const c = itemPoint(s, GUITAR.chair.x, 0, GUITAR.chair.z);
  return { x: c[0], y: c[2], heading: s.poseLook, height: GUITAR.seat };
}

function standPose(s: Spot): Pose {
  const r = guitarOnStand();
  const at = itemPoint(s, r.at[0], r.at[1], r.at[2]);
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(r.rot[0], s.place.yaw + r.rot[1], r.rot[2], "YXZ"));
  return { at, quat: q };
}

export function lapPose(f: Frame): Pose {
  const L = GUITAR_MOVE.lap;
  const hipsY = (f.rootY ?? 0) + 0.95 + f.body.hips[1];
  const at = toWorld(f, [L.x, hipsY + L.y, L.z]);
  const neck = new THREE.Vector3(Math.cos(L.up) * Math.cos(L.yaw), Math.sin(L.up), Math.cos(L.up) * Math.sin(L.yaw));
  const top = new THREE.Vector3(0, Math.sin(L.back), Math.cos(L.back));
  const rot = new THREE.Matrix4().makeRotationY(f.heading);
  return { at, quat: align([1, 0, 0], [0, 0, 1], neck.applyMatrix4(rot), top.applyMatrix4(rot)) };
}

export function carryPose(f: Frame): Pose {
  const C = GUITAR_MOVE.carry;
  const at = toWorld(f, [C.x, C.y, C.z]);
  const rot = new THREE.Matrix4().makeRotationY(f.heading);
  return { at, quat: align([1, 0, 0], [0, 0, 1], new THREE.Vector3(0.15, 1, 0).normalize().applyMatrix4(rot), new THREE.Vector3(0, 0, 1).applyMatrix4(rot)) };
}

function mixPose(a: Pose, b: Pose, k: number): Pose {
  const q = smooth(clamp01(k));
  return { at: lerp3(a.at, b.at, q), quat: a.quat.clone().slerp(b.quat, q) };
}

export function onGuitar(p: Pose, local: Vec3): Vec3 {
  const v = new THREE.Vector3(local[0], local[1], local[2]).applyQuaternion(p.quat);
  return [p.at[0] + v.x, p.at[1] + v.y, p.at[2] + v.z];
}

export function heldOf(f: Frame, p: Pose, opacity = 1): Held {
  return { kind: "guitar", hand: null, opacity, at: p.at, rot: bodyRot({ at: p.at, quat: p.quat, grip: p.at }, f.heading) };
}

export function neckGrip(p: Pose, fret: number): Vec3 {
  const g = guitarPoint(fret, 2.5);
  const F = GUITAR_MOVE.fret;
  return onGuitar(p, [g[0], g[1] + F.below, F.behind]);
}

export function bodyGrip(p: Pose): Vec3 {
  return onGuitar(p, [0.17, -0.1, GUITAR.body.deep / 2 + 0.03]);
}

// A strum's stroke across the strings (beats), and how far a ghost stroke back clears them (m).
const STROKE = 0.32;
const GHOST_LIFT = 0.03;

export function guitarHands(f: Frame, p: Pose, beat: number): Frame {
  const M = GUITAR_MOVE;
  const fl = track(score, "L", beat, 0.35);
  const fa = fl.from?.fret ?? 2;
  const fb = fl.to?.fret ?? fa;
  const left = arc(neckGrip(p, fa), neckGrip(p, fb), fl.move, 0.012);
  const press = fl.press;
  f.hands.L = { p: left, w: 1, elbow: M.elbow.L, wrist: [0.25 + 0.12 * press, -1.3, -0.3] };
  const st = track(score, "R", beat, 0.2);
  const dir = st.from?.bow ?? 1;
  const u = st.from ? smooth(clamp01(st.c.since / STROKE)) : 0;
  let across = dir > 0 ? M.strum.across * (1 - 2 * u) : M.strum.across * (2 * u - 1);
  // Two strokes the same way: between them the hand comes back off the strings (a ghost stroke, as long as a stroke,
  // ending where the next one starts), so the next stroke never starts from the far side in one frame.
  let off = 0;
  if (st.from && st.to && (st.to.bow ?? 1) === dir) {
    const span = Math.min(STROKE, st.c.since + st.c.until - STROKE);
    const r = span > 0 ? smooth(clamp01(1 - st.c.until / span)) : 0;
    across += (dir > 0 ? 2 : -2) * M.strum.across * r;
    off = GHOST_LIFT * Math.sin(Math.PI * r);
  }
  const hole = GUITAR.hole.x - 0.03;
  const right = onGuitar(p, [hole, across, GUITAR.body.deep / 2 + M.strum.out + off]);
  f.hands.R = { p: right, w: 1, elbow: M.elbow.R, wrist: [0.3, 0, 0.4 + M.strum.wrist * (across / M.strum.across) * 0.5] };
  return f;
}

function playing(s: Spot, t: number): Frame {
  const M = GUITAR_MOVE;
  const total = score.bars * score.meter;
  const beat = beatAt(score, t);
  const f = seated(chairSeat(s), t);
  nudge(f.body, "spine", M.lean);
  nudge(f.body, "chest", 0.02, sway(beat, total, M.sway, 2));
  nudge(f.body, "head", 0.22 + 0.03 * Math.sin((beat % 1) * Math.PI * 2), 0.3);
  const p = lapPose(f);
  guitarHands(f, p, beat);
  f.held = [heldOf(f, p)];
  f.look = { p: onGuitar(p, [0.25, 0, 0]), w: 0.6 };
  return f;
}

function frontOf(s: Spot, d: number): { x: number; y: number } {
  const c = chairSeat(s);
  return { x: c.x + Math.sin(c.heading) * d, y: c.y + Math.cos(c.heading) * d };
}

function standFront(s: Spot): { x: number; y: number; heading: number } {
  const st = itemPoint(s, GUITAR.stand.x, 0, GUITAR.stand.z + GUITAR_MOVE.standFront);
  return { x: st[0], y: st[2], heading: s.look };
}

export function guitarHeld(phase: Phase, t: number, info: Pick<Info, "cut" | "stopped">): number {
  const M = GUITAR_MOVE;
  const grab = (k: number) => smooth(clamp01((k - M.marks.grab + 0.06) / 0.08));
  if (phase === "loop") return 1;
  if (phase === "enter") return grab(t / M.enter);
  if (info.cut) {
    const s = info.stopped;
    return s && s.phase === "enter" ? grab(s.t / M.enter) : 1;
  }
  return grab(1 - t / M.exit);
}

function approach(s: Spot, k: number, t: number): Frame {
  const M = GUITAR_MOVE.marks;
  const home = standing(s.stand.x, s.stand.y, s.look, t);
  const sf = standFront(s);
  const atStand = standing(sf.x, sf.y, sf.heading, t);
  const fr = frontOf(s, GUITAR_MOVE.front);
  const seat = chairSeat(s);
  const atChair = standing(fr.x, fr.y, seat.heading, t);
  const rest = standPose(s);
  if (k < M.walk) return stepBetween(home, atStand, k / M.walk);
  if (k < M.carry) {
    const f = blend(atStand, atStand, 0);
    const q = (k - M.walk) / (M.carry - M.walk);
    const reach = smooth(clamp01(q / 0.45));
    const lift = smooth(clamp01((q - 0.45) / 0.55));
    const carry = carryPose(f);
    const p = mixPose(rest, carry, lift);
    const B = GUITAR_MOVE.bend;
    const dip = Math.sin(Math.PI * clamp01(q));
    nudge(f.body, "spine", B.spine * dip);
    nudge(f.body, "chest", B.chest * dip);
    nudge(f.body, "head", B.head * dip);
    const l = neckGrip(p, GUITAR_MOVE.hold);
    const r = bodyGrip(p);
    f.hands.L = { p: l, w: reach, elbow: [0.9, -0.6, -0.2], wrist: [0, -1.2, -0.3] };
    f.hands.R = { p: r, w: smooth(clamp01((q - 0.55) / 0.35)), elbow: [-0.9, -0.6, -0.2], wrist: [0, 1.0, 0.3] };
    f.held = [heldOf(f, p)];
    f.look = { p: rest.at, w: 0.7 * (1 - lift) };
    return f;
  }
  if (k < M.sit) {
    const q = (k - M.carry) / (M.sit - M.carry);
    const walk = clamp01(q / 0.45);
    const f = walk < 1 ? stepBetween(atStand, atChair, walk) : sitDown(atChair, seat, 0.35 + 0.65 * ((q - 0.45) / 0.55), t, GUITAR_MOVE.front);
    const p = carryPose(f);
    f.hands.L = { p: neckGrip(p, GUITAR_MOVE.hold), w: 1, elbow: [0.9, -0.6, -0.2], wrist: [0, -1.2, -0.3] };
    f.hands.R = { p: bodyGrip(p), w: 1, elbow: [-0.9, -0.6, -0.2], wrist: [0, 1.0, 0.3] };
    f.held = [heldOf(f, p)];
    return f;
  }
  const q = smooth((k - M.sit) / (1 - M.sit));
  const f = seated(seat, t);
  const work = playing(s, 0);
  const p = mixPose(carryPose(f), lapPose(f), q);
  const out = blend(f, work, q);
  const l = lerp3(neckGrip(p, GUITAR_MOVE.hold), work.hands.L!.p, q);
  const r = lerp3(bodyGrip(p), work.hands.R!.p, q);
  out.hands.L = { ...work.hands.L!, p: l };
  out.hands.R = { ...work.hands.R!, p: r };
  out.held = [heldOf(out, p)];
  return out;
}

function faded(f: Frame, o: number): Frame {
  f.held = f.held.map((h) => ({ ...h, opacity: h.opacity * o })).filter((h) => h.opacity > 0.001);
  return f;
}

function guitarFrame(ctx: Ctx, phase: Phase, t: number, info: Info): Frame {
  const s = spotOf(ctx);
  const M = GUITAR_MOVE;
  if (phase === "loop") return playing(s, t);
  if (phase === "enter") return faded(approach(s, t / M.enter, t), guitarHeld(phase, t, info));
  if (!info.cut) return faded(approach(s, 1 - t / M.exit, t), guitarHeld(phase, t, info));
  const seat = chairSeat(s);
  const fr = frontOf(s, M.front);
  const atChair = standing(fr.x, fr.y, seat.heading, t);
  const home = standing(s.stand.x, s.stand.y, s.look, t);
  const st = info.stopped;
  const sat = !st || st.phase === "loop" || (st.phase === "enter" && st.t / M.enter > M.marks.carry + 0.2);
  const k = t / M.exit;
  const f = !sat ? stepBetween(info.from ? standing(info.from.x, info.from.y, info.from.heading, t) : atChair, home, k) : standUp(home, seat, k, t, M.front, 0.5);
  return easeHands(f, info.from, k);
}

export const guitar: MoveDef = {
  id: "guitar",
  group: "idle_time",
  item: "guitar",
  held: "guitar",
  enter: GUITAR_MOVE.enter,
  loop: loopSeconds(score),
  exit: GUITAR_MOVE.exit,
  facing: "free",
  exitBlend: 0.12,
  beats: barBeats(score),
  allow: [
    { body: /^(hips|thigh\.[LR])$/, part: /^chair\.(cushion|seat)$/ },
    { body: /^(hand|forearm)\.[LR]$/, part: /^guitar\./ },
  ],
  frame: guitarFrame,
};

export function guitarFx(live: Live) {
  const rest = live.part("guitar.rest");
  return (st: FxState) => {
    if (!rest) return;
    const on = st.move === "guitar" && st.phase !== "idle";
    const h = on ? guitarHeld(st.phase as Phase, st.t, { cut: st.cut, stopped: st.stopped }) : 0;
    const k = on && st.phase === "exit" && st.cut ? h * (1 - smooth(clamp01(st.k / 0.7))) : h;
    show(rest, 1 - k > 0.01, 1 - k);
  };
}

export const GUITAR_KIT: Kit = { kind: "guitar", moves: [guitar], fx: guitarFx };

