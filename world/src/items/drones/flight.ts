import data from "../../protocol/drones.json";
import type { DroneFlight } from "../../protocol/DroneFlight";
import type { DroneView } from "../../protocol/DroneView";
import type { DroneWork } from "../../protocol/DroneWork";
import type { DroneWorkKind } from "../../protocol/DroneWorkKind";
import type { DronesView } from "../../protocol/DronesView";

export type P3 = [number, number, number];

export const DRONES = data as unknown as {
  count: number;
  docks: P3[];
  ceiling: number;
  dock_z: number;
  dock_plate: number;
  dock_drop: number;
  lanes: number[];
  hover_z: number;
  greet_z: number;
  min_z: number;
  half_h: number;
  radius: number;
  tilt_max: number;
  // How far under a door head a drone's top stays, and how far its centre keeps from every wall and piece of furniture.
  head_margin: number;
  // The rooms whose ceiling hangs under the lanes over open floor, and the lowest it hangs: the drones fly under it.
  room_ceilings: { room: string; low: number }[];
  clear: number;
  charge_ms: number;
  // Every door's head (the first-person lintel, or the greenhouse's and the terrace's own), which flights pass under.
  door_heads: { room: string; side: string; a: number; b: number; head: number }[];
  stops: { item: string; room: string; work: DroneWorkKind; at: P3; aim: P3 }[];
};

export const MOTION = {
  probeMs: 150,
  lean: 0.12,
  leanAccel: 0.18,
  bobM: 0.012,
  bobHz: 0.7,
  turnSpeed: 0.05,
  turnMs: 1000,
  turnSamples: 11,
  dockYaw: 0,
  bobSpeed: 0.12,
  waveEase: 0.4,
  waveRoll: 0.2,
  waveHz: 1.6,
};

export type Pose = { x: number; y: number; z: number; heading: number; pitch: number; roll: number; speed: number; docked: boolean; work: DroneWork | null; workT: number };

export function docked(): DronesView {
  return { drones: DRONES.docks.map((_, dock) => ({ dock, docked_at: 0, flight: null })) };
}

export function pointAt(f: DroneFlight, t: number): P3 {
  const { points, times } = f;
  if (t <= times[0]) return points[0];
  const last = times.length - 1;
  if (t >= times[last]) return points[last];
  let lo = 0;
  let hi = last;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (times[mid] <= t) lo = mid;
    else hi = mid;
  }
  // Between its samples the drone follows a monotone cubic in time on each axis (Fritsch–Carlson), so its velocity
  // is continuous where the server's samples bend or change pace (a straight line through them stayed linear in
  // position, but turned and changed speed at every sample in one frame), and it never overshoots a sample: a
  // hover (two equal samples) holds still and the path stays inside each step's box, as clear as the line was.
  const span = Math.max(1, times[lo + 1] - times[lo]);
  const u = (t - times[lo]) / span;
  const a = points[lo];
  const b = points[lo + 1];
  const h00 = 2 * u * u * u - 3 * u * u + 1;
  const h10 = u * u * u - 2 * u * u + u;
  const h01 = -2 * u * u * u + 3 * u * u;
  const h11 = u * u * u - u * u;
  const out: P3 = [0, 0, 0];
  for (let k = 0; k < 3; k++) {
    const m0 = slopeAt(f, lo, k) * span;
    const m1 = slopeAt(f, lo + 1, k) * span;
    out[k] = h00 * a[k] + h10 * m0 + h01 * b[k] + h11 * m1;
  }
  return out;
}

// The monotone tangent (per ms) of axis `k` at sample `i`: zero at an end, at a hover or where the path turns back
// on that axis, else the harmonic mean of the two steps' slopes (which keeps the cubic inside each step).
function slopeAt(f: DroneFlight, i: number, k: number): number {
  const { points, times } = f;
  if (i <= 0 || i >= points.length - 1) return 0;
  const d0 = (points[i][k] - points[i - 1][k]) / Math.max(1, times[i] - times[i - 1]);
  const d1 = (points[i + 1][k] - points[i][k]) / Math.max(1, times[i + 1] - times[i]);
  if (d0 * d1 <= 0) return 0;
  const w0 = 2 * (times[i + 1] - times[i]) + (times[i] - times[i - 1]);
  const w1 = times[i + 1] - times[i] + 2 * (times[i] - times[i - 1]);
  return (w0 + w1) / (w0 / d0 + w1 / d1);
}

function velocity(f: DroneFlight, t: number): P3 {
  const h = MOTION.probeMs;
  const a = pointAt(f, t - h);
  const b = pointAt(f, t + h);
  const s = (2 * h) / 1000;
  return [(b[0] - a[0]) / s, (b[1] - a[1]) / s, (b[2] - a[2]) / s];
}

function nextMove(f: DroneFlight, t: number): { at: number; heading: number } | null {
  const { points, times } = f;
  for (let k = Math.max(1, times.findIndex((x) => x > t)); k > 0 && k < points.length; k++) {
    const a = points[k - 1];
    const b = points[k];
    if (Math.hypot(b[0] - a[0], b[1] - a[1]) > 0.02) return { at: times[k - 1], heading: Math.atan2(b[0] - a[0], b[1] - a[1]) };
  }
  return null;
}

function aimFrom(f: DroneFlight, t: number, aim: [number, number, number]): number {
  const p = pointAt(f, t);
  return Math.atan2(aim[0] - p[0], aim[1] - p[1]);
}

export function targetHeading(f: DroneFlight, t: number): number {
  const last = f.times.length - 1;
  if (t < f.times[0] || t >= f.times[last]) return MOTION.dockYaw;
  const work = workAt(f, t);
  if (work) return aimFrom(f, t, work.aim);
  const v = velocity(f, t);
  if (Math.hypot(v[0], v[1]) > MOTION.turnSpeed) return Math.atan2(v[0], v[1]);
  const move = nextMove(f, t);
  const coming = f.works.find((w) => w.start >= t && (!move || w.start <= move.at));
  if (coming) return aimFrom(f, t, coming.aim);
  return move ? move.heading : MOTION.dockYaw;
}

export function headingAt(f: DroneFlight | null, t: number): number {
  if (!f) return MOTION.dockYaw;
  const step = MOTION.turnMs / (MOTION.turnSamples - 1);
  const g0 = Math.floor(t / step) * step;
  const a = (t - g0) / step;
  let prev: number | null = null;
  let sum = 0;
  let weight = 0;
  for (let k = MOTION.turnSamples - 1; k >= -1; k--) {
    let h = targetHeading(f, g0 - k * step);
    if (prev !== null) h = prev + Math.atan2(Math.sin(h - prev), Math.cos(h - prev));
    prev = h;
    const w = k === -1 ? a : k === MOTION.turnSamples - 1 ? 1 - a : 1;
    sum += h * w;
    weight += w;
  }
  return sum / weight;
}

function ease(x: number): number {
  const k = Math.max(0, Math.min(1, x));
  return k * k * (3 - 2 * k);
}

export function flying(f: DroneFlight | null, t: number): boolean {
  return !!f && f.times.length > 0 && t >= f.times[0] && t < f.times[f.times.length - 1];
}

export function workAt(f: DroneFlight | null, t: number): DroneWork | null {
  if (!f) return null;
  return f.works.find((w) => t >= w.start && t < w.end) ?? null;
}

export function poseAt(d: DroneView, t: number, still = false): Pose {
  const dock = DRONES.docks[d.dock];
  const f = d.flight;
  if (!f || !flying(f, t)) return { x: dock[0], y: dock[2], z: dock[1], heading: f && !still ? headingAt(f, t) : MOTION.dockYaw, pitch: 0, roll: 0, speed: 0, docked: true, work: null, workT: 0 };
  const p = pointAt(f, t);
  const v = velocity(f, t);
  const speed = Math.hypot(v[0], v[1]);
  const work = workAt(f, t);
  const heading = still && work ? aimFrom(f, t, work.aim) : headingAt(f, t);
  const v0 = velocity(f, t - MOTION.probeMs);
  const v1 = velocity(f, t + MOTION.probeMs);
  const dt = (2 * MOTION.probeMs) / 1000;
  const ax = (v1[0] - v0[0]) / dt;
  const ay = (v1[1] - v0[1]) / dt;
  const fwd = [Math.sin(heading), Math.cos(heading)];
  const along = ax * fwd[0] + ay * fwd[1];
  const side = ax * fwd[1] - ay * fwd[0];
  const clamp = (x: number) => Math.max(-DRONES.tilt_max, Math.min(DRONES.tilt_max, x));
  let pitch = clamp(MOTION.lean * (speed / 0.9) + MOTION.leanAccel * along);
  let roll = clamp(MOTION.leanAccel * side);
  const workT = work ? (t - work.start) / 1000 : 0;
  const swing = work ? ease(workT / MOTION.waveEase) * ease((work.end - t) / 1000 / MOTION.waveEase) : 0;
  if (work?.kind === "wave" && !still) roll = clamp(roll + Math.sin(workT * Math.PI * 2 * MOTION.waveHz) * MOTION.waveRoll * swing);
  else if (work?.kind === "wave") roll = MOTION.waveRoll * 0.8;
  const calm = 1 - ease(Math.hypot(speed, v[2]) / MOTION.bobSpeed);
  const settled = ease((t - f.times[0]) / 1000 / MOTION.waveEase) * ease((f.times[f.times.length - 1] - t) / 1000 / MOTION.waveEase);
  const bob = still ? 0 : Math.sin((t / 1000) * Math.PI * 2 * MOTION.bobHz + d.dock) * MOTION.bobM * calm * settled;
  pitch = Number.isFinite(pitch) ? pitch : 0;
  roll = Number.isFinite(roll) ? roll : 0;
  return { x: p[0], y: p[2] + bob, z: p[1], heading, pitch, roll, speed: Math.hypot(v[0], v[1], v[2]), docked: false, work, workT };
}

export function chargeAt(d: DroneView, t: number): number {
  if (flying(d.flight, t)) return 0;
  const since = t - d.docked_at;
  return Math.max(0, Math.min(1, since / DRONES.charge_ms));
}
