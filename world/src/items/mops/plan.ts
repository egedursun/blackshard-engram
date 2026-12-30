import { house } from "../../house";
import type { MopLeg, MopLegKind, MopView, MopsView, Point } from "../../protocol";
import { roundCorners } from "../../anim/corners";
import { trapezoid } from "../../anim/gait";

export const MOP_PLAN = { trailFade: 24_000, trailStep: 0.2, trailMax: 80, corner: 0.2 };

export type Dock = { id: string; pose: Point; stand: Point };

export type MopPose = {
  x: number;
  y: number;
  heading: number;
  kind: MopLegKind | "docked";
  room: string | null;
  moving: boolean;
  phase: number;
  charging: boolean;
};

export type TrailDot = { x: number; y: number; heading: number; age: number };

export function mopDocks(): Map<string, Dock> {
  const out = new Map<string, Dock>();
  for (const i of house.items) if (i.item === "mop_dock") out.set(i.id, { id: i.id, pose: { x: i.pose[0], y: i.pose[1] }, stand: { x: i.stand[0], y: i.stand[1] } });
  return out;
}

export function heldAt(view: MopsView, t: number): number {
  return view.frozen_at === null ? t : Math.min(t, view.frozen_at);
}

export function legAt(r: MopView, t: number): MopLeg | null {
  for (const l of r.legs) if (t >= l.start && t < l.start + l.duration_ms) return l;
  return null;
}

function length(path: Point[]): number {
  let s = 0;
  for (let k = 1; k < path.length; k++) s += Math.hypot(path[k].x - path[k - 1].x, path[k].y - path[k - 1].y);
  return s;
}

export function along(path: Point[], d: number): { x: number; y: number; heading: number | null } {
  let left = Math.max(0, d);
  for (let k = 1; k < path.length; k++) {
    const a = path[k - 1];
    const b = path[k];
    const seg = Math.hypot(b.x - a.x, b.y - a.y);
    if (seg < 1e-9) continue;
    const heading = Math.atan2(b.x - a.x, b.y - a.y);
    if (left <= seg) return { x: a.x + ((b.x - a.x) * left) / seg, y: a.y + ((b.y - a.y) * left) / seg, heading };
    left -= seg;
  }
  const last = path[path.length - 1] ?? { x: 0, y: 0 };
  let heading: number | null = null;
  for (let k = path.length - 1; k > 0 && heading === null; k--) if (Math.hypot(path[k].x - path[k - 1].x, path[k].y - path[k - 1].y) > 1e-9) heading = Math.atan2(path[k].x - path[k - 1].x, path[k].y - path[k - 1].y);
  return { x: last.x, y: last.y, heading };
}

function outward(dock: Dock): number {
  return Math.atan2(dock.stand.x - dock.pose.x, dock.stand.y - dock.pose.y);
}

// A leg as the robot drives it: its corners rounded on the shared corner rule (anim/corners.ts) at `MOP_PLAN.corner`
// metres, so it never turns its travel in one frame, and its time eased by the walk profile the server times every
// leg with (rules::stride_ms, gait.ts trapezoid), so it starts and stops with a ramp instead of at full speed.
const driven = new WeakMap<MopLeg, Point[]>();

export function legPath(l: MopLeg): Point[] {
  let p = driven.get(l);
  if (!p) {
    p = l.path.length > 2 ? roundCorners(l.path, MOP_PLAN.corner) : l.path;
    driven.set(l, p);
  }
  return p;
}

// How far along its driven path (0 to 1) a leg is at `phase` of its time.
export function legShare(l: MopLeg, phase: number): number {
  const total = length(legPath(l));
  return l.duration_ms > 0 && total > 0 ? trapezoid(phase, l.duration_ms / 1000, total) : phase;
}

export function poseOf(r: MopView, t: number, dock: Dock, last: number | null = null): MopPose {
  const l = legAt(r, t);
  if (!l) {
    const out = r.legs.length && t < r.legs[0].start ? r.legs[0].path[0] : dock.pose;
    return { x: out.x, y: out.y, heading: outward(dock), kind: "docked", room: null, moving: false, phase: 0, charging: t < r.ready_at };
  }
  const phase = l.duration_ms > 0 ? Math.min(1, Math.max(0, (t - l.start) / l.duration_ms)) : 0;
  const path = legPath(l);
  const p = path.length > 1 ? along(path, length(path) * legShare(l, phase)) : { x: path[0].x, y: path[0].y, heading: null };
  const moving = l.path.length > 1 && l.kind !== "scan" && l.kind !== "wait";
  const heading = l.kind === "dock" || l.kind === "undock" ? outward(dock) : (p.heading ?? last ?? outward(dock));
  return { x: p.x, y: p.y, heading, kind: l.kind, room: l.room, moving, phase, charging: false };
}

export function trailOf(r: MopView, t: number, fade = MOP_PLAN.trailFade, step = MOP_PLAN.trailStep, max = MOP_PLAN.trailMax): TrailDot[] {
  const out: TrailDot[] = [];
  for (const l of r.legs) {
    if (l.kind !== "mop" || l.path.length < 2) continue;
    const end = l.start + l.duration_ms;
    if (end < t - fade || l.start > t) continue;
    const path = legPath(l);
    const total = length(path);
    if (total < 1e-9) continue;
    const speed = total / Math.max(1, l.duration_ms);
    const from = Math.max(l.start, t - fade);
    const to = Math.min(end, t);
    let d = Math.ceil(((from - l.start) * speed) / step) * step;
    // The sheen reaches as far as the robot has driven (the eased share of the leg), each dot aged by the leg's pace.
    const reach = total * legShare(l, Math.min(1, (to - l.start) / Math.max(1, l.duration_ms)));
    for (; d <= reach; d += step) {
      const at = along(path, d);
      out.push({ x: at.x, y: at.y, heading: at.heading ?? 0, age: t - (l.start + d / speed) });
    }
  }
  out.sort((a, b) => a.age - b.age);
  return out.slice(0, max);
}

export function nextChange(view: MopsView, t: number): number {
  let due = Infinity;
  for (const r of view.robots) {
    for (const l of r.legs) {
      for (const edge of [l.start, l.start + l.duration_ms]) if (edge > t) due = Math.min(due, edge - t);
    }
    if (r.ready_at > t) due = Math.min(due, r.ready_at - t);
  }
  return due;
}

export function busy(view: MopsView, t: number): boolean {
  const at = heldAt(view, t);
  return view.frozen_at === null && view.robots.some((r) => legAt(r, at) !== null);
}
