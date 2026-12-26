import type { Vec3 } from "../../../../character/pose";
import type { Point } from "../../../../layout";
import { blend, toRoot, toWorld, type Frame, type Hand, type Held } from "../../../frame";
import { ISO } from "../../../../scene/camera";
import { ARM_LOWER, ARM_UPPER, fk, jointPoint } from "../../../ik";
import { walkRoute } from "../../../spots";
import { easedWalk, pathOf, walkSeconds } from "../../kit";
import type { Info } from "../../types";
import { clamp01, reachTo as rawReach, smooth, stand } from "../../private/util";

export const COMMON = { ease: 2.0, near: 0.6, fade: 0.12, seam: 0.3, slack: 0.02, eye: 1.5, glance: 3, round: 0.45, arc: 6, sharp: 0.35, back: 2.6, kink: 0.08 };

export function routeSeconds(a: Point, b: Point): number {
  return walkSeconds(walkRoute(a, b)) * COMMON.ease;
}

export function walkBetween(a: Point, b: Point, q: number, seconds: number, t: number, endHeading: number): Frame {
  return easedWalk(pathOf(walkRoute(a, b)), q, seconds, t, endHeading);
}

export function local(f: Pick<Frame, "x" | "y" | "heading">, right: number, up: number, forward: number): Vec3 {
  return toWorld(f, [-right, up, forward]);
}

export function grasp(at: Vec3, heading: number, yaw: number, grip: Vec3): Vec3 {
  const g = toWorld({ x: 0, y: 0, heading: heading + yaw }, grip);
  return [at[0] + g[0], at[1] + g[1], at[2] + g[2]];
}

export function propAt(palm: Vec3, heading: number, yaw: number, grip: Vec3): Vec3 {
  const g = toWorld({ x: 0, y: 0, heading: heading + yaw }, grip);
  return [palm[0] - g[0], palm[1] - g[1], palm[2] - g[2]];
}

export function shown(kind: string, at: Vec3, rot: Vec3, opacity = 1, scale?: number, hand: Held["hand"] = null): Held {
  return scale === undefined ? { kind, hand, at, rot, opacity } : { kind, hand, at, rot, opacity, scale };
}

export function mix(a: Vec3, b: Vec3, k: number, lift = 0): Vec3 {
  const q = smooth(clamp01(k));
  return [a[0] + (b[0] - a[0]) * q, a[1] + (b[1] - a[1]) * q + lift * Math.sin(Math.PI * clamp01(k)), a[2] + (b[2] - a[2]) * q];
}

export function hump(k: number, a: number, b: number): number {
  if (k <= a || k >= b) return 0;
  return Math.sin(((k - a) / (b - a)) * Math.PI);
}

export function rest(f: Frame, side: "L" | "R"): Vec3 {
  return local(f, side === "R" ? 0.2 : -0.2, 0.86, 0.06);
}

export function relocal(from: Frame, to: Pick<Frame, "x" | "y" | "heading">, p: Vec3): Vec3 {
  return toWorld(to, toRoot(from, p));
}

export function nearestStop(points: Point[], p: Point): Point | null {
  let best: Point | null = null;
  let d = COMMON.near;
  for (const q of points) {
    const e = Math.hypot(q.x - p.x, q.y - p.y);
    if (e < d) {
      d = e;
      best = q;
    }
  }
  return best;
}

export function cutStand(info: Info, points: Point[], t: number): Frame {
  const from = info.from!;
  const to = nearestStop(points, { x: from.x, y: from.y }) ?? { x: from.x, y: from.y };
  return stand(to, from.heading, t);
}

export function seamed(fn: (t: number) => Frame, marks: number[], window: number = COMMON.seam): (t: number) => Frame {
  return (t: number) => {
    const f = fn(t);
    for (let i = 1; i < marks.length - 1; i++) {
      const m = marks[i];
      if (t >= m && t < m + window) return blend(fn(m - 1e-4), f, smooth((t - m) / window));
    }
    return f;
  };
}

export function shoulder(f: Frame, side: "L" | "R"): Vec3 {
  const p = jointPoint(fk(f.body), `upperArm.${side}`);
  return toWorld(f, [p.x, p.y + (f.rootY ?? 0), p.z]);
}

export function within(f: Frame, side: "L" | "R", p: Vec3): Vec3 {
  const s = shoulder(f, side);
  const d = [p[0] - s[0], p[1] - s[1], p[2] - s[2]];
  const len = Math.hypot(d[0], d[1], d[2]);
  const most = ARM_UPPER + ARM_LOWER - COMMON.slack;
  if (len <= most) return p;
  const k = most / len;
  return [s[0] + d[0] * k, s[1] + d[1] * k, s[2] + d[2] * k];
}

export function reachTo(f: Frame, side: "L" | "R", p: Vec3, w = 1, extra: Partial<Hand> = {}): Frame {
  return rawReach(f, side, w > 0.001 ? within(f, side, p) : p, w, extra);
}

export const HINGE = { hips: 0.2, spine: 0.13, chest: 0.07, head: -0.12, back: 0.02 };

export function hinge(f: Frame, k: number, H: typeof HINGE = HINGE): Frame {
  f.body = { ...f.body, joints: { ...f.body.joints }, hips: [f.body.hips[0], f.body.hips[1], f.body.hips[2] - H.back * k] };
  for (const [j, v] of [["hips", H.hips], ["spine", H.spine], ["chest", H.chest], ["head", H.head]] as const) {
    const a = f.body.joints[j];
    f.body.joints[j] = [a[0] + v * k, a[1], a[2]];
  }
  return f;
}

export function settled(info: Info, f: Frame, k: number): Frame {
  return info.from ? blend(info.from, f, smooth(clamp01(k))) : f;
}

export function glance(f: Frame, w: number): Frame {
  if (w <= 0.001) return f;
  const y = f.rootY ?? 0;
  const cam: Vec3 = [f.x + ISO.x * COMMON.glance, COMMON.eye - y + ISO.y * COMMON.glance, f.y + ISO.z * COMMON.glance];
  const k = Math.min(1, w);
  const look = f.look;
  f.look = look ? { p: [look.p[0] + (cam[0] - look.p[0]) * k, look.p[1] + (cam[1] - look.p[1]) * k, look.p[2] + (cam[2] - look.p[2]) * k], w: Math.max(look.w, k) } : { p: cam, w: k };
  return f;
}

function straight(points: Point[]): Point[] {
  const out: Point[] = [points[0]];
  for (let i = 1; i < points.length - 1; i++) {
    const a = out[out.length - 1];
    const e = points[i];
    const b = points[i + 1];
    const cross = (e.x - a.x) * (b.y - e.y) - (e.y - a.y) * (b.x - e.x);
    const dot = (e.x - a.x) * (b.x - e.x) + (e.y - a.y) * (b.y - e.y);
    if (Math.abs(Math.atan2(cross, dot)) > COMMON.kink) out.push(e);
  }
  out.push(points[points.length - 1]);
  return out;
}

export function rounded(raw: Point[], r: number = COMMON.round, n: number = COMMON.arc): Point[] {
  const points = straight(raw);
  const out: Point[] = [points[0]];
  for (let i = 1; i < points.length - 1; i++) {
    const a = points[i - 1];
    const e = points[i];
    const b = points[i + 1];
    const la = Math.hypot(e.x - a.x, e.y - a.y);
    const lb = Math.hypot(b.x - e.x, b.y - e.y);
    const ua = { x: (e.x - a.x) / Math.max(la, 1e-6), y: (e.y - a.y) / Math.max(la, 1e-6) };
    const ub = { x: (b.x - e.x) / Math.max(lb, 1e-6), y: (b.y - e.y) / Math.max(lb, 1e-6) };
    const turn = Math.acos(Math.max(-1, Math.min(1, ua.x * ub.x + ua.y * ub.y)));
    const d = Math.min(r, la * 0.45, lb * 0.45);
    if (turn < COMMON.sharp || turn > COMMON.back || d < 0.02) {
      out.push(e);
      continue;
    }
    const p0 = { x: e.x - ua.x * d, y: e.y - ua.y * d };
    const p2 = { x: e.x + ub.x * d, y: e.y + ub.y * d };
    for (let j = 0; j <= n; j++) {
      const q = j / n;
      out.push({ x: (1 - q) * (1 - q) * p0.x + 2 * (1 - q) * q * e.x + q * q * p2.x, y: (1 - q) * (1 - q) * p0.y + 2 * (1 - q) * q * e.y + q * q * p2.y });
    }
  }
  out.push(points[points.length - 1]);
  return out;
}
