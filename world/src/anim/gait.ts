import type { Foot } from "./frame";
import { ANKLE } from "./ik";
import { smooth } from "./sequence";
import { DIM } from "../character/rig";

export const GAIT_IK = {
  stride: 1.5,
  stance: 0.5,
  front: 0.34,
  heel: 0.085,
  lift: 0.07,
  width: 0.105,
  toeOff: 0.55,
  strike: 0.22,
  strikeSpan: 0.18,
  rollFrom: 0.55,
  ramp: 0.5,
  rampMin: 0.25,
  topSpeed: 2.15,
  glide: 0.15,
  speed: 2.0,
  maxStep: 1.0,
  startPhase: 0.3,
  lead: 0,
  settle: 0.03,
  land: 0.97,
  minStep: 0.4,
  rampIn: 0.45,
  rampOut: 0.5,
  reach: 0.995,
  table: 0.01,
  release: 0.8,
  catch: 0.55,
  window: 5,
  coast: 0.35,
  swingReach: 0.97,
};

export type TrackPoint = { x: number; y: number; heading: number };
export type Track = { length: number; start?: number; feet?: Partial<Record<"L" | "R", TrackPoint>>; at(d: number): TrackPoint };

const SOLE_Y = -0.061;
const HEEL_Z = -0.06;
const TOE_Z = 0.15;

function glide(x: number): number {
  const a = GAIT_IK.glide;
  const v = 1 / (1 - a);
  if (x < a) return (v * x * x) / (2 * a);
  if (x > 1 - a) return 1 - (v * (1 - x) * (1 - x)) / (2 * a);
  return v * (x - a / 2);
}

function clamp01(v: number): number {
  return Math.min(1, Math.max(0, v));
}

function pivot(contactZ: number, localZ: number, theta: number): { z: number; y: number } {
  const c = Math.cos(theta);
  const sn = Math.sin(theta);
  const ry = SOLE_Y * c - localZ * sn;
  const rz = SOLE_Y * sn + localZ * c;
  return { z: contactZ - rz, y: -ry };
}

function strikeOffset(theta: number): { z: number; y: number } {
  const p = pivot(HEEL_Z, HEEL_Z, theta);
  return { z: p.z, y: p.y };
}

function rollOffset(theta: number): { z: number; y: number } {
  const p = pivot(TOE_Z, TOE_Z, theta);
  return { z: p.z, y: p.y };
}

export function stepScale(d: number, length: number): number {
  const G = GAIT_IK;
  const a = Math.min(1, d / G.rampIn, Number.isFinite(length) ? (length - d) / G.rampOut : 1);
  return G.minStep + (1 - G.minStep) * smooth(clamp01(a));
}

export type PhaseMap = { phi(d: number): number; dist(phi: number): number; scale(d: number): number; start: number; end: number | null; length: number; prior?: PhaseMap; settled?: number };

const maps = new Map<string, PhaseMap>();

function integrate(scale: (d: number) => number, lo: number, hi: number): { at(d: number): number } {
  const G = GAIT_IK;
  const n = Math.max(2, Math.ceil((hi - lo) / G.table) + 1);
  const step = (hi - lo) / (n - 1);
  const table = new Float64Array(n);
  for (let i = 1; i < n; i++) table[i] = table[i - 1] + step / (G.stride * scale(lo + (i - 0.5) * step));
  return {
    at(d: number): number {
      if (d <= lo) return (d - lo) / (G.stride * scale(lo));
      if (d >= hi) return table[n - 1] + (d - hi) / (G.stride * scale(hi));
      const x = (d - lo) / step;
      const i = Math.min(n - 2, Math.floor(x));
      return table[i] + (table[i + 1] - table[i]) * (x - i);
    },
  };
}

const infinite = integrate((d) => stepScale(d, Infinity), 0, GAIT_IK.rampIn);


export type Speed = { key: string; at(d: number): number };

export function speedScale(v: number): number {
  const G = GAIT_IK;
  return Math.min(G.maxStep, Math.max(G.minStep, Math.sqrt(Math.max(0, v) / G.speed)));
}

export function phaseMap(length: number, from = 0, speed?: Speed): PhaseMap {
  const key = `${length}|${from}|${speed?.key ?? ""}`;
  const hit = maps.get(key);
  if (hit) return hit;
  const G = GAIT_IK;
  const finite = Number.isFinite(length);
  const exit = from > 0;
  const decel = (d: number) => (d <= from || !finite ? 1 : G.minStep + (1 - G.minStep) * smooth(clamp01((length - d) / Math.max(1e-6, length - from))));
  const scale = exit ? (d: number) => Math.min(stepScale(d, Infinity), decel(d)) : speed && finite ? (d: number) => Math.min(speedScale(speed.at(d)), stepScale(d, length)) : (d: number) => stepScale(d, length);
  const lead = G.startPhase;
  let base: (d: number) => number;
  if (!finite) base = (d) => lead + infinite.at(d);
  else if (exit) {
    const p0 = lead + infinite.at(from);
    const tail = integrate(scale, from, length);
    base = (d) => (d <= from ? lead + infinite.at(d) : p0 + tail.at(d));
  } else {
    const run = integrate(scale, 0, length);
    base = (d) => lead + run.at(d);
  }
  let phi = base;
  let end: number | null = null;
  if (finite) {
    const lift = G.stance;
    const p0 = exit ? base(from) : lead;
    const p1 = base(length);
    const window = exit ? Math.max(1e-6, length - from) : Math.min(length, G.window);
    const least = exit ? Math.ceil(2 * p0 - 1e-9) / 2 : Math.ceil(2 * (p0 + 0.2) - 1e-9) / 2;
    const up = Math.max(least, Math.ceil(2 * (p1 - lift) - 1e-9) / 2);
    const down = Math.max(least, Math.floor(2 * (p1 - lift)) / 2);
    end = (exit && p1 - (down + lift) <= G.coast ? down : up) + lift;
    const extra = end - p1;
    const c0 = length - window;
    phi = (d) => (d <= c0 ? base(d) : base(d) + extra * smooth(clamp01((d - c0) / window)));
  }
  const map: PhaseMap = {
    phi,
    dist: (p) => invert(phi, p, exit ? from - 3 : 0, finite ? length : Math.max(from, 0) + 1e4),
    scale,
    start: lead,
    end,
    length,
    prior: exit ? phaseMap(Infinity) : undefined,
    settled: exit ? base(from) + 1 - G.stance : undefined,
  };
  if (maps.size > 2000) maps.clear();
  maps.set(key, map);
  return map;
}

function invert(phi: (d: number) => number, p: number, lo: number, hi: number): number {
  if (p <= phi(lo)) return lo;
  if (p >= phi(hi)) return hi;
  let a = lo;
  let b = hi;
  for (let i = 0; i < 48; i++) {
    const m = (a + b) / 2;
    if (phi(m) < p) a = m;
    else b = m;
  }
  return (a + b) / 2;
}

type Plant = { x: number; y: number; heading: number; kind: "start" | "end" | "step" };

function plantAt(track: Track, map: PhaseMap, strike: number, side: 1 | -1): Plant {
  const G = GAIT_IK;
  const lateral = (p: TrackPoint) => ({ x: p.x + Math.cos(p.heading) * G.width * side, y: p.y - Math.sin(p.heading) * G.width * side });
  if (strike <= map.start + 1e-6) {
    const given = track.feet?.[side > 0 ? "L" : "R"];
    if (given) return { ...given, kind: "start" };
    const p = track.at(0);
    const h = track.start ?? p.heading;
    return { ...lateral({ ...p, heading: h }), heading: h, kind: "start" };
  }
  if (map.end !== null && strike >= map.end - G.stance - 1e-6) {
    const p = track.at(track.length);
    return { ...lateral(p), heading: p.heading, kind: "end" };
  }
  const use = map.prior && map.settled !== undefined && strike < map.settled ? map.prior : map;
  const d = use.dist(strike);
  const ahead = d + G.front * use.scale(d);
  const p = track.at(Number.isFinite(track.length) ? Math.min(ahead, track.length) : ahead);
  return { ...lateral(p), heading: p.heading, kind: "step" };
}

type FootWorld = { x: number; y: number; z: number; heading: number; toe: number; weight: number; air: number };

function footWorld(track: Track, map: PhaseMap, phi: number, offset: number, side: 1 | -1): FootWorld {
  const G = GAIT_IK;
  const u = (((phi + offset) % 1) + 1) % 1;
  const strike = phi - u;
  if (u < G.stance) {
    const plant = plantAt(track, map, strike, side);
    const k = u / G.stance;
    let theta = 0;
    let off = { z: 0, y: -SOLE_Y };
    if (plant.kind === "step" && k < G.strikeSpan) {
      theta = -G.strike * (1 - smooth(k / G.strikeSpan));
      off = strikeOffset(theta);
    } else if (plant.kind !== "end" && k > G.rollFrom) {
      const rollStart = strike + G.rollFrom * G.stance;
      const lift = strike + G.stance;
      const from = plant.kind === "start" ? Math.max(rollStart, map.start) : rollStart;
      theta = G.toeOff * smooth(clamp01((phi - from) / Math.max(1e-6, lift - from)));
      off = rollOffset(theta);
    }
    const fx = Math.sin(plant.heading);
    const fz = Math.cos(plant.heading);
    return { x: plant.x + fx * off.z, y: off.y, z: plant.y + fz * off.z, heading: plant.heading, toe: theta, weight: plant.kind === "end" ? 1 : 1 - smooth((k - G.release) / (1 - G.release)), air: 0 };
  }
  const prev = plantAt(track, map, strike, side);
  let next = plantAt(track, map, strike + 1, side);
  if (next.kind === "end" && map.prior && map.settled !== undefined && strike + G.stance < map.settled - (1 - G.stance)) {
    const natural = plantAt(track, map.prior, strike + 1, side);
    const from = map.settled - (1 - G.stance);
    const w = smooth(clamp01((phi - from) / Math.max(1e-6, strike + 1 - from)));
    let dh = (next.heading - natural.heading) % (Math.PI * 2);
    if (dh > Math.PI) dh -= Math.PI * 2;
    if (dh < -Math.PI) dh += Math.PI * 2;
    next = { x: natural.x + (next.x - natural.x) * w, y: natural.y + (next.y - natural.y) * w, heading: natural.heading + dh * w, kind: "end" };
  }
  const began = strike + G.stance;
  const late = prev.kind === "start" && began < map.start;
  const k = late ? clamp01((phi - map.start) / Math.max(1e-6, strike + 1 - map.start)) : (u - G.stance) / (1 - G.stance);
  const liftTheta = prev.kind === "end" || late ? 0 : G.toeOff;
  const landTheta = next.kind === "step" ? -G.strike : 0;
  const a = rollOffset(liftTheta);
  const b = strikeOffset(landTheta);
  const az = a.z;
  const bz = b.z;
  const e = glide(clamp01((k - G.lead) / (1 - G.lead - G.settle)));
  const start = { x: prev.x + Math.sin(prev.heading) * az, z: prev.y + Math.cos(prev.heading) * az };
  const end = { x: next.x + Math.sin(next.heading) * bz, z: next.y + Math.cos(next.heading) * bz };
  let dh = (next.heading - prev.heading) % (Math.PI * 2);
  if (dh > Math.PI) dh -= Math.PI * 2;
  if (dh < -Math.PI) dh += Math.PI * 2;
  return {
    x: start.x + (end.x - start.x) * e,
    z: start.z + (end.z - start.z) * e,
    y: a.y + (b.y - a.y) * smooth(k) + G.lift * Math.sin(Math.PI * Math.min(1, k / G.land)),
    heading: prev.heading + dh * e,
    toe: liftTheta + (landTheta - liftTheta) * smooth(k * 1.2),
    weight: smooth((k - G.catch) / (1 - G.catch)),
    air: Math.sin(Math.PI * clamp01(k)),
  };
}

function toLocal(root: TrackPoint, x: number, z: number): [number, number] {
  const dx = x - root.x;
  const dz = z - root.y;
  const c = Math.cos(root.heading);
  const s = Math.sin(root.heading);
  return [dx * c - dz * s, dx * s + dz * c];
}

export type Gait = { feet: Partial<Record<"L" | "R", Foot>>; hips: number; phase: number };

const LEG = DIM.thigh + DIM.shin;

export function trackGait(track: Track, map: PhaseMap, d: number, root: TrackPoint = track.at(d)): Gait {
  const phi = map.phi(d);
  const feet: Partial<Record<"L" | "R", Foot>> = {};
  let hip = 0;
  const legs = (["L", "R"] as const).map((side) => {
    const sx = side === "L" ? 1 : -1;
    const w = footWorld(track, map, phi, side === "L" ? 0 : 0.5, sx);
    const [lx, lz] = toLocal(root, w.x, w.z);
    const hx = sx * DIM.hipX;
    const h = Math.hypot(lx - hx, lz);
    const reach = GAIT_IK.reach * LEG;
    const top = w.y + (ANKLE + SOLE_Y) + Math.sqrt(Math.max(0, reach * reach - h * h));
    hip = Math.min(hip, w.weight * Math.min(0, top - (DIM.hipHeight + DIM.hipY)));
    return { side, sx, w, lx, lz, hx };
  });
  for (const { side, sx, w, lx, lz, hx } of legs) {
    let yaw = (w.heading - root.heading) % (Math.PI * 2);
    if (yaw > Math.PI) yaw -= Math.PI * 2;
    if (yaw < -Math.PI) yaw += Math.PI * 2;
    const p: [number, number, number] = [lx, w.y + (ANKLE + SOLE_Y), lz];
    const hy = DIM.hipHeight + DIM.hipY + hip;
    const v = [p[0] - hx, p[1] - hy, p[2]];
    const d = Math.hypot(v[0], v[1], v[2]);
    const max = GAIT_IK.swingReach * LEG;
    if (w.air > 0 && d > max) {
      const k = (d - (d - max) * w.air) / d;
      p[0] = hx + v[0] * k;
      p[1] = hy + v[1] * k;
      p[2] = v[2] * k;
    }
    feet[side] = { p, knee: [sx * 0.08, 0, 1], toe: w.toe, yaw };
  }
  return { feet, hips: hip, phase: phi };
}

export function gaitPhase(distance: number): number {
  return distance / GAIT_IK.stride;
}

function rampShare(total: number, length?: number): number {
  const G = GAIT_IK;
  let r = Math.min(G.ramp / Math.max(total, 1e-6), 0.5);
  if (length !== undefined && total > 0) r = Math.min(r, Math.max(Math.min(G.rampMin / total, 0.5), 1 - length / total / G.topSpeed));
  return r;
}

export function trapezoid(k: number, total: number, length?: number): number {
  const r = rampShare(total, length);
  const c = Math.min(1, Math.max(0, k));
  const v = 1 / (1 - r);
  if (c < r) return (v * c * c) / (2 * r);
  if (c > 1 - r) return 1 - (v * (1 - c) * (1 - c)) / (2 * r);
  return v * (c - r / 2);
}

export function trapezoidSpeed(total: number, length: number): Speed {
  const r = rampShare(total, length);
  const top = length / total / (1 - r);
  const ramp = (top * r * total) / 2;
  return {
    key: `${total.toFixed(4)}:${length.toFixed(4)}`,
    at(d: number): number {
      const edge = Math.min(Math.max(d, 0), Math.max(0, length - d));
      if (edge >= ramp) return top;
      return top * Math.sqrt(Math.max(0, edge) / Math.max(1e-9, ramp));
    },
  };
}
