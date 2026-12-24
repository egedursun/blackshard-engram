import type { Vec3 } from "../../../character/pose";
import { forwardOf, rightOf, type Point } from "../../../layout";
import { blend, type Frame, type Hand } from "../../frame";
import { makePath, sample } from "../../path";
import { smooth } from "../../sequence";
import { nudge, seatFeet } from "../../stance";
import { angleLerp, clamp01, easedSpeed, footPlants, seated, standing, stepBetween, walkAlong, type Seat } from "../kit";
import { ANKLE } from "../../ik";
import type { Origin, Spot } from "../types";

export const MOVE = {
  stepMax: 0.5,
  twoSteps: 0.75,
  quickStride: 0.35,
  turnIn: 0.45,
  strideRamp: 0.35,
  sitTurn: 0.4,
  sitLower: 0.92,
  crouch: { spine: 0.32, chest: 0.12, head: -0.16 },
  footLead: 0.04,
  turnGap: 0.6,
  turnShare: 0.16,
  sidestep: 0.36,
};

export function origin(x: number, y: number, heading: number): Origin {
  return { x, y, heading };
}

export function stand(s: Spot): Origin {
  return origin(s.stand.x, s.stand.y, s.look);
}

export function ahead(o: Origin, forward: number, right = 0): Origin {
  const f = forwardOf(o.heading);
  const r = rightOf(o.heading);
  return origin(o.x + f.x * forward + r.x * right, o.y + f.y * forward + r.y * right, o.heading);
}

export function modelPoint(s: Spot, x: number, z: number): Point {
  const p = s.model(x, 0, z);
  return { x: p[0], y: p[2] };
}

export function towards(from: Point, to: Point): number {
  return Math.atan2(to.x - from.x, to.y - from.y);
}

export function posed(o: Origin, t: number): Frame {
  return standing(o.x, o.y, o.heading, t);
}

export function travel(a: Origin, b: Origin, k: number, t: number, via: Point[] = [], seconds = 1, quick = false): Frame {
  const pts = [{ x: a.x, y: a.y }, ...via, { x: b.x, y: b.y }];
  const path = makePath(pts);
  if (path.length <= MOVE.stepMax && via.length === 0) return stepBetween(posed(a, t), posed(b, t), k);
  if (k <= 0) return posed(a, t);
  if (k >= 1) return posed(b, t);
  if (path.length < MOVE.twoSteps && via.length === 0) {
    const mid = origin((a.x + b.x) / 2, (a.y + b.y) / 2, angleLerp(a.heading, b.heading, 0.5));
    return k < 0.5 ? stepBetween(posed(a, t), posed(mid, t), k * 2) : stepBetween(posed(mid, t), posed(b, t), k * 2 - 1);
  }
  const h0 = sample(path, Math.min(path.length, 0.05)).heading;
  const h1 = sample(path, Math.max(0, path.length - 0.05)).heading;
  if (quick) {
    const d = path.length * clamp01(k);
    const turn = MOVE.turnIn;
    const heading = d < turn ? angleLerp(a.heading, sample(path, d).heading, smooth(d / turn)) : undefined;
    const v = path.length / Math.max(0.1, seconds);
    return walkAlong(path, d, t, b.heading, a.heading, heading, footPlants(posed(a, t)), { key: `even:${v.toFixed(3)}`, at: () => v * MOVE.quickStride });
  }
  const ta = gap(a.heading, h0) > MOVE.turnGap ? MOVE.turnShare : 0;
  const tb = gap(b.heading, h1) > MOVE.turnGap ? MOVE.turnShare : 0;
  const a1 = origin(a.x, a.y, h0);
  const b1 = origin(b.x, b.y, h1);
  if (k < ta) return stepBetween(posed(a, t), posed(a1, t), k / ta);
  if (k > 1 - tb) return stepBetween(posed(b1, t), posed(b, t), (k - (1 - tb)) / tb);
  const q = smooth(clamp01((k - ta) / (1 - ta - tb)));
  return walkAlong(path, path.length * q, t, tb > 0 ? h1 : b.heading, h0, undefined, footPlants(posed(a1, t)), easedSpeed(path.length, seconds * (1 - ta - tb)));
}

function gap(a: number, b: number): number {
  const d = Math.abs(a - b) % (Math.PI * 2);
  return Math.min(d, Math.PI * 2 - d);
}

export function seatOrigin(s: Spot, z: number): Origin {
  const p = s.model(0, 0, z);
  return origin(p[0], p[2], s.poseLook);
}

export function seatOf(o: Origin, height: number, feet?: number): Seat {
  return { x: o.x, y: o.y, heading: o.heading, height, feet };
}

export function sitDown(from: Frame, seat: Seat, front: number, k: number, t: number): Frame {
  const f0 = forwardOf(seat.heading);
  const pre = standing(seat.x + f0.x * front, seat.y + f0.y * front, seat.heading, t);
  if (k < MOVE.sitTurn) return stepBetween(from, pre, k / MOVE.sitTurn);
  const sit = seated(seat, t);
  if (k >= MOVE.sitLower) return sit;
  const q = smooth((k - MOVE.sitTurn) / (MOVE.sitLower - MOVE.sitTurn));
  const f = blend(pre, sit, q);
  const end = seatFeet(seat.feet);
  const target = end.L?.p[2] ?? 0;
  const z = front * q + MOVE.footLead + (target - front - MOVE.footLead) * q * q;
  for (const side of ["L", "R"] as const) {
    const e = end[side]!;
    f.feet[side] = { p: [e.p[0], e.p[1], z], knee: e.knee };
  }
  const c = Math.sin(q * Math.PI);
  nudge(f.body, "spine", MOVE.crouch.spine * c);
  nudge(f.body, "chest", MOVE.crouch.chest * c);
  nudge(f.body, "head", MOVE.crouch.head * c);
  return f;
}

export function local(f: Pick<Frame, "x" | "y" | "heading">, right: number, up: number, forward: number): Vec3 {
  const fw = forwardOf(f.heading);
  const r = rightOf(f.heading);
  return [f.x + fw.x * forward + r.x * right, up, f.y + fw.y * forward + r.y * right];
}

export function hash(n: number): number {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

export function reachTo(f: Frame, side: "L" | "R", p: Vec3, k: number, extra: Partial<Hand> = {}): Frame {
  if (k <= 0) return f;
  const cur = f.hands[side];
  if (cur && cur.w >= 0.999) {
    const e = extra.elbow && cur.elbow ? [0, 1, 2].map((i) => cur.elbow![i] + (extra.elbow![i] - cur.elbow![i]) * k) : extra.elbow ?? cur.elbow;
    const wr = extra.wrist && cur.wrist ? [0, 1, 2].map((i) => cur.wrist![i] + (extra.wrist![i] - cur.wrist![i]) * k) : extra.wrist ?? cur.wrist;
    f.hands[side] = { ...cur, ...extra, p: [cur.p[0] + (p[0] - cur.p[0]) * k, cur.p[1] + (p[1] - cur.p[1]) * k, cur.p[2] + (p[2] - cur.p[2]) * k], w: 1, elbow: e as Vec3 | undefined, wrist: wr as Vec3 | undefined };
  } else f.hands[side] = { ...extra, p, w: k };
  return f;
}

export function sidestep(a: { x: number; y: number; heading: number }, b: { x: number; y: number; heading: number }, k: number, t: number): Frame {
  const dist = Math.hypot(b.x - a.x, b.y - a.y);
  const steps = Math.max(1, Math.round(dist / MOVE.sidestep));
  const q = clamp01(k) * steps;
  const i = Math.min(steps - 1, Math.floor(q));
  const u = q - i;
  const r = rightOf(a.heading);
  const lateral = ((b.x - a.x) * r.x + (b.y - a.y) * r.y) / steps;
  const s0 = i / steps;
  const root = s0 + smooth(u) / steps;
  const f = posed(origin(a.x + (b.x - a.x) * root, a.y + (b.y - a.y) * root, a.heading), t);
  if (k <= 0 || k >= 1) return f;
  const lead = lateral > 0 ? "R" : "L";
  const trail = lead === "R" ? "L" : "R";
  const moved = (w0: number) => smooth(clamp01((u - w0) / 0.6));
  for (const [side, w0] of [[lead, 0], [trail, 0.4]] as const) {
    const foot = f.feet[side];
    if (!foot) continue;
    const off = (moved(w0) - smooth(u)) * lateral;
    const lift = Math.sin(Math.PI * clamp01((u - w0) / 0.6));
    foot.p = [foot.p[0] - off, ANKLE + 0.045 * lift, foot.p[2]];
  }
  return f;
}

export function carryHands(f: Frame, from: Frame | null, k: number): Frame {
  if (!from) return f;
  const e = smooth(clamp01(k));
  for (const side of ["L", "R"] as const) {
    const a = from.hands[side];
    const b = f.hands[side];
    if (a && b && a.w >= 0.999 && b.w >= 0.999) f.hands[side] = { ...b, p: [a.p[0] + (b.p[0] - a.p[0]) * e, a.p[1] + (b.p[1] - a.p[1]) * e, a.p[2] + (b.p[2] - a.p[2]) * e] };
  }
  return f;
}
