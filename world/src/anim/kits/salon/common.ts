import * as THREE from "three";
import type { Vec3 } from "../../../character/pose";
import { DIM } from "../../../character/rig";
import { forwardOf, rightOf, type Point } from "../../../layout";
import { blend, clonePose, frame, type Frame, type Hand } from "../../frame";
import { ANKLE, fk, jointPoint } from "../../ik";
import { angleLerp } from "../../path";
import { smooth } from "../../sequence";
import { nudge, seatBody, seatFeet, seatHips } from "../../stance";
import { body, clamp01, seated, standing, stepBetween, type Seat } from "../kit";
import type { Origin, Spot } from "../types";
import { fade as fadeObj } from "../../../fx/glow";

export const SHORT_BLEND = 0.15;

export const MOUTH = { y: 0.062, z: 0.145 };

export const COMMON = {
  turnEnd: 0.35,
  lowerEnd: 0.9,
  footLead: 0.04,
  crouch: { spine: 0.32, chest: 0.12, head: -0.18 },
  pace: 2.0,
};

export function seg(t: number, a: number, b: number): number {
  return clamp01((t - a) / (b - a));
}

export function sm(t: number, a: number, b: number): number {
  return smooth(seg(t, a, b));
}

export function ahead(o: Point, heading: number, d: number, side = 0): Point {
  const f = forwardOf(heading);
  const r = rightOf(heading);
  return { x: o.x + f.x * d + r.x * side, y: o.y + f.y * d + r.y * side };
}

export function standAt(p: Point, heading: number, t: number): Frame {
  return standing(p.x, p.y, heading, t);
}

export function stepped(s: Spot, d: number, t: number, side = 0): Frame {
  const p = ahead(s.pose, s.poseLook, d, side);
  return standing(p.x, p.y, s.poseLook, t);
}

export function sitDown(stand: Frame, seat: Seat, k: number, t: number, front: number): Frame {
  const fw = forwardOf(seat.heading);
  const pre = standing(seat.x + fw.x * front, seat.y + fw.y * front, seat.heading, t);
  if (k < COMMON.turnEnd) return stepBetween(stand, pre, k / COMMON.turnEnd);
  const sit = seated(seat, t);
  if (k >= COMMON.lowerEnd) return sit;
  const q = smooth((k - COMMON.turnEnd) / (COMMON.lowerEnd - COMMON.turnEnd));
  const f = blend(pre, sit, q);
  const end = seatFeet(seat.feet);
  const ez = end.L?.p[2] ?? 0;
  const z = front * q + COMMON.footLead + (ez - front - COMMON.footLead) * q * q;
  for (const side of ["L", "R"] as const) {
    const e = end[side]!;
    f.feet[side] = { p: [e.p[0], e.p[1], z], knee: e.knee };
  }
  const c = Math.sin(q * Math.PI);
  nudge(f.body, "spine", COMMON.crouch.spine * c);
  nudge(f.body, "chest", COMMON.crouch.chest * c);
  nudge(f.body, "head", COMMON.crouch.head * c);
  return f;
}

export function seatedOn(seat: Seat, t: number, feetFloor = 0, feetAhead?: number): Frame {
  const p = seatBody(seat.height, seat.back);
  const breath = Math.sin((t / 4.2) * Math.PI * 2);
  nudge(p, "chest", -0.01 * breath);
  const f = frame(seat.x, seat.y, seat.heading, p);
  f.feet = seatFeet(feetAhead ?? seat.feet, undefined, feetFloor);
  const lap = seatHips(seat.height) + DIM.hipHeight + 0.1;
  f.hands.L = { p: body(f, [0.12, lap, 0.24]), w: 1, elbow: [0.6, -1, -0.4], wrist: [0.6, 0, -0.2] };
  f.hands.R = { p: body(f, [-0.12, lap, 0.24]), w: 1, elbow: [-0.6, -1, -0.4], wrist: [0.6, 0, 0.2] };
  return f;
}

export function withBody(f: Frame, edit: (p: Frame["body"]) => void): Frame {
  f.body = clonePose(f.body);
  edit(f.body);
  return f;
}

export function crouchTo(f: Frame, depth: number): Frame {
  const k = clamp01(depth);
  f.body = clonePose(f.body);
  f.body.hips = [f.body.hips[0], f.body.hips[1] - 0.34 * k, f.body.hips[2] - 0.1 * k];
  nudge(f.body, "hips", 0.25 * k);
  nudge(f.body, "spine", 0.22 * k);
  nudge(f.body, "chest", 0.1 * k);
  nudge(f.body, "head", -0.12 * k);
  f.feet = {
    L: { p: [0.12, ANKLE, 0.06], knee: [0.3, 0.2, 1] },
    R: { p: [-0.12, ANKLE, -0.06], knee: [-0.3, 0.2, 1] },
  };
  return f;
}

export function bow(f: Frame, k: number): Frame {
  f.body = clonePose(f.body);
  nudge(f.body, "hips", 0.12 * k);
  nudge(f.body, "spine", 0.2 * k);
  nudge(f.body, "chest", 0.12 * k);
  nudge(f.body, "head", -0.1 * k);
  f.body.hips = [f.body.hips[0], f.body.hips[1] - 0.02 * k, f.body.hips[2] - 0.06 * k];
  return f;
}

export function grip(p: Vec3, extra: Partial<Hand> = {}): Hand {
  return { p, w: 1, ...extra };
}

export function mid(a: Vec3, b: Vec3): Vec3 {
  return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
}

export function originOf(f: Frame): Origin {
  return { x: f.x, y: f.y, heading: f.heading };
}

export function turnTo(f: Frame, heading: number, k: number): Frame {
  f.heading = angleLerp(f.heading, heading, k);
  return f;
}

export function stationary(a: Frame, b: Frame, k: number): Frame {
  return blend(a, b, smooth(clamp01(k)));
}

export function mouth(f: Frame, out = 0.07, down = 0): Vec3 {
  const sk = fk(f.body);
  const p = jointPoint(sk, "head", [0, MOUTH.y - down, MOUTH.z + out]);
  return body(f, [p.x, p.y, p.z]);
}

export function chest(f: Frame, up: number, out: number, side = 0): Vec3 {
  const sk = fk(f.body);
  const p = jointPoint(sk, "chest", [side, up, out]);
  return body(f, [p.x, p.y, p.z]);
}

export const KNEEL = { hips: -0.44, back: -0.06, front: 0.22, behind: -0.36, ankle: 0.1, lean: 0.35 };

export function kneelTo(f: Frame, depth: number): Frame {
  const k = clamp01(depth);
  f.body = clonePose(f.body);
  f.body.hips = [f.body.hips[0], f.body.hips[1] + KNEEL.hips * k, f.body.hips[2] + KNEEL.back * k];
  nudge(f.body, "spine", KNEEL.lean * 0.5 * k);
  nudge(f.body, "chest", KNEEL.lean * 0.3 * k);
  f.feet = {
    L: { p: [0.12, ANKLE, KNEEL.front * k], knee: [0.2, 1, 0.35] },
    R: { p: [-0.12, ANKLE + (KNEEL.ankle - ANKLE) * k, KNEEL.behind * k], knee: [-0.1, -1, 0.5 * k + 1 - k], toe: 0.9 * k },
  };
  return f;
}

export const SHOW = { head: -0.38, neck: -0.16 };

export function showFace(f: Frame, k: number): Frame {
  f.body.joints.head[1] += SHOW.head * k;
  f.body.joints.neck[1] += SHOW.neck * k;
  return f;
}

export function show(o: THREE.Object3D, visible: boolean, opacity = 1): void {
  fadeObj(o, opacity);
  o.visible = visible && opacity > 0.01;
}


export function facingTo(from: Point, to: Vec3 | Point): number {
  const x = Array.isArray(to) ? to[0] : to.x;
  const z = Array.isArray(to) ? to[2] : to.y;
  return Math.atan2(x - from.x, z - from.y);
}

export function posed(s: Spot, heading: number, t: number): Frame {
  return standing(s.pose.x, s.pose.y, heading, t);
}

export function pivot(f: Frame, from: number, to: number, k: number): Frame {
  const q = clamp01(k);
  f.heading = angleLerp(from, to, smooth(q));
  const turn = Math.abs(Math.atan2(Math.sin(to - from), Math.cos(to - from)));
  if (turn < 0.05 || q <= 0 || q >= 1) return f;
  const lift = Math.sin(q * Math.PI * 2);
  const foot = f.feet[lift > 0 ? "L" : "R"];
  const a = Math.min(1, turn / 0.6) * Math.abs(lift);
  if (foot) foot.p = [foot.p[0], foot.p[1] + 0.045 * a, foot.p[2] - 0.01 * a];
  return f;
}

export function turned(s: Spot, from: number, to: number, k: number, t: number): Frame {
  return pivot(posed(s, from, t), from, to, k);
}

export function inStep(s: Spot, dir: number, d: number, heading: number, t: number, moving = 0, back = 0): Frame {
  const fw = forwardOf(dir);
  const f = standing(s.pose.x + fw.x * d, s.pose.y + fw.y * d, heading, t);
  const q = clamp01(moving);
  if (q <= 0 || q >= 1) return f;
  const lift = Math.sin(q * Math.PI * 2);
  const foot = f.feet[(lift > 0) !== back > 0 ? "L" : "R"];
  if (foot) foot.p = [foot.p[0], foot.p[1] + 0.06 * Math.abs(lift), foot.p[2] - 0.06 * back * Math.abs(lift)];
  return f;
}

export function stepTrack(t: number, spans: [number, number, number][]): { d: number; moving: number; back: number } {
  let d = 0;
  for (const [a, b, to] of spans) {
    if (t <= a) return { d, moving: 0, back: 0 };
    if (t < b) return { d: d + (to - d) * smooth((t - a) / (b - a)), moving: (t - a) / (b - a), back: to < d ? 1 : 0 };
    d = to;
  }
  return { d, moving: 0, back: 0 };
}

export const FADE = 0.15;

export function fadeIn(t: number, at: number, span = FADE): number {
  return sm(t, at, at + span);
}

export function standUp(stand: Frame, seat: Seat, k: number, t: number, front: number, split = 0.45): Frame {
  const fw = forwardOf(seat.heading);
  const pre = standing(seat.x + fw.x * front, seat.y + fw.y * front, seat.heading, t);
  if (k >= split) return stepBetween(pre, stand, (k - split) / (1 - split));
  return sitDown(stand, seat, COMMON.turnEnd + (COMMON.lowerEnd - COMMON.turnEnd) * (1 - k / split), t, front);
}

export function own(list: THREE.Object3D[]): void {
  for (const o of list)
    o.traverse((c) => {
      const m = c as THREE.Mesh;
      if (m.isMesh && !Array.isArray(m.material)) m.material = m.material.clone();
    });
}
