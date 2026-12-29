import type { Foot } from "./frame";
import { ANKLE } from "./ik";
import { smooth } from "./sequence";
import { DIM } from "../character/rig";
import { GAIT, type Pose } from "../character/pose";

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
  rampBrisk: 0.1,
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
  redirect: 0.6,
  landed: 0.25,
  pivot: 0.3,
  pivotSpan: 0.6,
  pivotRamp: 0.7,
  carryRise: 2.0,
  dutyFrom: 2.0,
  dutyTo: 4.0,
  dutyMin: 0.2,
  dutyAt: [0.4, 0.6, 0.8, 1],
  crouch: 0.05,
  round: 0.12,
  startFast: 0.15,
  glideRun: 0.12,
  startHold: 0.05,
  startSpan: 1,
  runStep: 1.55,
  growSpeed: 3,
  growFrom: 0.9,
  growIn: 1.5,
  footSpeed: 5.7,
  dutyLeast: 0.1,
  fitSamples: 16,
  fitSteps: 10,
  fitFloor: 0.05,
  strikeRun: 0.4,
  toeRun: 0.6,
  rollRun: 0.3,
  armRun: 0.45,
  elbowRun: 1.0,
  armBack: 0.1,
  catchRun: 0.3,
  runBlend: 0.5,
};

export type TrackPoint = { x: number; y: number; heading: number };
export type Carried = { strike: number; plant: Plant; next: Plant | null; turn: number; stance: number; swing?: number };
export type Carry = { phase: number; start: number; speed: number; reach: number; pivot: number; run?: number; feet: Partial<Record<"L" | "R", Carried>> };
export type Track = { length: number; start?: number; feet?: Partial<Record<"L" | "R", TrackPoint>>; carry?: Carry; at(d: number): TrackPoint };

const SOLE_Y = -0.061;
const HEEL_Z = -0.06;
const TOE_Z = 0.15;

function glide(x: number, a = GAIT_IK.glide): number {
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

export type PhaseMap = { phi(d: number): number; dist(phi: number): number; scale(d: number): number; duty(phi: number): number; stepDuty(strike: number): number; speed?: Speed; start: number; end: number | null; length: number; prior?: PhaseMap; settled?: number };

function runOf(stance: number): number {
  return clamp01((GAIT_IK.stance - stance) / (GAIT_IK.stance - GAIT_IK.dutyMin));
}

function footRoll(stance: number): { strike: number; toeOff: number; rollFrom: number; catch: number } {
  const G = GAIT_IK;
  const r = runOf(stance);
  return { strike: G.strike * (1 - (1 - G.strikeRun) * r), toeOff: G.toeOff * (1 - (1 - G.toeRun) * r), rollFrom: G.rollFrom + (G.rollRun - G.rollFrom) * r, catch: G.catch + (G.catchRun - G.catch) * r };
}

export function dutyOf(v: number): number {
  const G = GAIT_IK;
  return G.stance - (G.stance - G.dutyMin) * smooth(clamp01((v - G.dutyFrom) / (G.dutyTo - G.dutyFrom)));
}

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


export type Speed = { key: string; at(d: number): number; timed?: boolean; brisk?: boolean };

export function speedScale(v: number): number {
  const G = GAIT_IK;
  return Math.min(G.maxStep, Math.max(G.minStep, Math.sqrt(Math.max(0, v) / G.speed)));
}

function timedScale(speed: Speed, step: number, d: number, moving = false): number {
  const G = GAIT_IK;
  const v = speed.at(d);
  const base = Math.min(speedScale(v), step);
  if (!speed.timed) return base;
  return base * (1 + (G.runStep - 1) * smooth(clamp01((v - G.growSpeed) / (G.dutyTo - G.growSpeed))) * smooth(clamp01((step - G.growFrom) / (1 - G.growFrom))) * (moving ? 1 : smooth(clamp01(d / G.growIn))));
}

function carryScale(d: number, length: number, pivot: number): number {
  const G = GAIT_IK;
  const turn = 1 - pivot * (1 - G.pivot) * (1 - smooth(clamp01(d / G.pivotSpan)));
  return Math.min(turn, G.minStep + (1 - G.minStep) * smooth(clamp01(Number.isFinite(length) ? (length - d) / G.rampOut : 1)));
}

export function phaseMap(length: number, from = 0, speed?: Speed, carried?: number, pivot = 0): PhaseMap {
  const key = `${length}|${from}|${speed?.key ?? ""}|${carried ?? ""}|${pivot}`;
  const hit = maps.get(key);
  if (hit) return hit;
  const G = GAIT_IK;
  const finite = Number.isFinite(length);
  const exit = from > 0;
  const timed = !!speed?.timed && finite && !exit;
  const decel = (d: number) => (d <= from || !finite ? 1 : G.minStep + (1 - G.minStep) * smooth(clamp01((length - d) / Math.max(1e-6, length - from))));
  const step = carried === undefined ? stepScale : (d: number, l: number) => carryScale(d, l, pivot);
  const scale = exit ? (d: number) => Math.min(stepScale(d, Infinity), decel(d)) : speed && finite ? (d: number) => timedScale(speed, step(d, length), d, carried !== undefined) : (d: number) => step(d, length);
  const lead = carried ?? (timed && !speed!.brisk ? G.startPhase - G.startFast * smooth(clamp01(1 - length / G.stride)) * smooth(clamp01((speed!.at(length / 2) - G.dutyFrom) / G.startSpan)) : G.startPhase);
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
    const least = exit || carried !== undefined ? Math.ceil(2 * p0 - 1e-9) / 2 : Math.ceil(2 * (p0 + 0.2) - 1e-9) / 2;
    const up = Math.max(least, Math.ceil(2 * (p1 - lift) - 1e-9) / 2);
    const down = Math.max(least, Math.floor(2 * (p1 - lift)) / 2);
    end = ((exit ? p1 - (down + lift) <= G.coast : timed && p1 - (down + lift) < G.round) ? down : up) + lift;
    const extra = end - p1;
    const c0 = length - window;
    phi = (d) => (d <= c0 ? base(d) : base(d) + extra * smooth(clamp01((d - c0) / window)));
  }
  const dist = (p: number) => invert(phi, p, exit ? from - 3 : 0, finite ? length : Math.max(from, 0) + 1e4);
  const map: PhaseMap = {
    phi,
    dist,
    scale,
    duty: timed ? (p) => dutyOf(speed!.at(dist(p))) : () => G.stance,
    stepDuty: timed ? stepDuties((s) => speed!.at(dist(s))) : () => G.stance,
    speed: timed ? speed : undefined,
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

function stepDuties(at: (phi: number) => number): (strike: number) => number {
  const memo = new Map<number, number>();
  return (strike) => {
    const hit = memo.get(strike);
    if (hit !== undefined) return hit;
    const v = Math.max(...GAIT_IK.dutyAt.map((k) => at(strike + k)));
    const out = dutyOf(v);
    if (memo.size > 64) memo.clear();
    memo.set(strike, out);
    return out;
  };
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

export type Plant = { x: number; y: number; heading: number; kind: "start" | "end" | "step" };

function mixPlant(a: Plant, b: Plant, w: number): Plant {
  let dh = (b.heading - a.heading) % (Math.PI * 2);
  if (dh > Math.PI) dh -= Math.PI * 2;
  if (dh < -Math.PI) dh += Math.PI * 2;
  return { x: a.x + (b.x - a.x) * w, y: a.y + (b.y - a.y) * w, heading: a.heading + dh * w, kind: b.kind };
}

function plantAt(track: Track, map: PhaseMap, strike: number, side: 1 | -1): Plant {
  const kept = track.carry?.feet[side > 0 ? "L" : "R"];
  if (kept && strike <= kept.strike + 1e-6) return kept.plant;
  if (kept?.next && strike <= kept.strike + 1 + 1e-6) return mixPlant(kept.next, freshPlant(track, map, strike, side), kept.turn);
  return freshPlant(track, map, strike, side);
}

function stanceFor(track: Track, map: PhaseMap, strike: number, side: 1 | -1): number {
  const G = GAIT_IK;
  const kept = track.carry?.feet[side > 0 ? "L" : "R"];
  if (kept && strike <= kept.strike + 1e-6) return kept.stance;
  if (strike <= map.start + 1e-6) return Math.min(G.stance, Math.max(map.stepDuty(strike), map.start - strike + G.startHold));
  if (map.end !== null && strike >= map.end - G.stance - 1e-6) return G.stance;
  return swingFit(track, map, strike, side, map.stepDuty(strike));
}

function travel(speed: Speed, from: number, to: number): number {
  const G = GAIT_IK;
  const step = (to - from) / G.fitSamples;
  let t = 0;
  for (let i = 0; i < G.fitSamples; i++) t += step / Math.max(G.fitFloor, speed.at(from + (i + 0.5) * step));
  return t;
}

function swingAt(map: PhaseMap, lift: number, land: number, phi: number, run: number): number {
  const k = clamp01((phi - lift) / Math.max(1e-6, land - lift));
  if (!map.speed || run <= 0 || k <= 0 || k >= 1) return k;
  const from = map.dist(lift);
  const whole = travel(map.speed, from, map.dist(land));
  return whole > 1e-9 ? k + (clamp01(travel(map.speed, from, map.dist(phi)) / whole) - k) * run : k;
}

function swingK(track: Track, map: PhaseMap, phi: number, strike: number, stance: number, side: 1 | -1, late: boolean): number {
  const kept = track.carry?.feet[side > 0 ? "L" : "R"];
  if (kept?.swing !== undefined && strike <= kept.strike + 1e-6) {
    const c = track.carry!.phase;
    return kept.swing + (1 - kept.swing) * clamp01((phi - c) / Math.max(1e-6, strike + 1 - c));
  }
  const s0 = track.carry?.start ?? map.start;
  return late ? clamp01((phi - s0) / Math.max(1e-6, strike + 1 - s0)) : swingAt(map, strike + stance, strike + 1, phi, runOf(stance));
}

function swingFit(track: Track, map: PhaseMap, strike: number, side: 1 | -1, duty: number): number {
  const G = GAIT_IK;
  const speed = map.speed;
  if (!speed) return duty;
  const a = plantAt(track, map, strike, side);
  const b = plantAt(track, map, strike + 1, side);
  const far = Math.hypot(b.x - a.x, b.y - a.y);
  const land = map.dist(strike + 1);
  const time = (k: number) => travel(speed, map.dist(strike + k), land);
  if (far <= G.footSpeed * time(duty)) return duty;
  let lo = Math.min(duty, G.dutyLeast);
  if (far > G.footSpeed * time(lo)) return lo;
  let hi = duty;
  for (let i = 0; i < G.fitSteps; i++) {
    const m = (lo + hi) / 2;
    if (far <= G.footSpeed * time(m)) lo = m;
    else hi = m;
  }
  return lo;
}

function freshPlant(track: Track, map: PhaseMap, strike: number, side: 1 | -1): Plant {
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
  const ahead = d + G.front * Math.min(1, use.scale(d) * (use.stepDuty(strike) / G.stance));
  const p = track.at(Number.isFinite(track.length) ? Math.min(ahead, track.length) : ahead);
  return { ...lateral(p), heading: p.heading, kind: "step" };
}

type FootWorld = { x: number; y: number; z: number; heading: number; toe: number; weight: number; air: number };

function footWorld(track: Track, map: PhaseMap, phi: number, offset: number, side: 1 | -1): FootWorld {
  const G = GAIT_IK;
  const s0 = track.carry?.start ?? map.start;
  const u = (((phi + offset) % 1) + 1) % 1;
  const strike = phi - u;
  const stance = stanceFor(track, map, strike, side);
  const roll = footRoll(stance);
  if (u < stance) {
    const plant = plantAt(track, map, strike, side);
    const k = u / stance;
    let theta = 0;
    let off = { z: 0, y: -SOLE_Y };
    if (plant.kind === "step" && k < G.strikeSpan) {
      theta = -roll.strike * (1 - smooth(k / G.strikeSpan));
      off = strikeOffset(theta);
    } else if (plant.kind !== "end" && k > roll.rollFrom) {
      const rollStart = strike + roll.rollFrom * stance;
      const lift = strike + stance;
      const from = plant.kind === "start" ? Math.max(rollStart, s0) : rollStart;
      theta = roll.toeOff * smooth(clamp01((phi - from) / Math.max(1e-6, lift - from)));
      off = rollOffset(theta);
    }
    const fx = Math.sin(plant.heading);
    const fz = Math.cos(plant.heading);
    return { x: plant.x + fx * off.z, y: off.y, z: plant.y + fz * off.z, heading: plant.heading, toe: theta, weight: plant.kind === "end" ? 1 : 1 - smooth((k - G.release) / (1 - G.release)), air: 0 };
  }
  const prev = plantAt(track, map, strike, side);
  const next = footNext(track, map, phi, strike, side);
  const began = strike + G.stance;
  const late = prev.kind === "start" && began < s0;
  const k = swingK(track, map, phi, strike, stance, side, late);
  const liftTheta = prev.kind === "end" || late ? 0 : roll.toeOff;
  const landTheta = next.kind === "step" ? -footRoll(stanceFor(track, map, strike + 1, side)).strike : 0;
  const a = rollOffset(liftTheta);
  const b = strikeOffset(landTheta);
  const az = a.z;
  const bz = b.z;
  const e = glide(clamp01((k - G.lead) / (1 - G.lead - G.settle)), G.glide - (G.glide - G.glideRun) * runOf(stance));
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
    weight: smooth((k - roll.catch) / (1 - roll.catch)),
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

export type Gait = { feet: Partial<Record<"L" | "R", Foot>>; hips: number; phase: number; run: number };

const LEG = DIM.thigh + DIM.shin;

export function trackGait(track: Track, map: PhaseMap, d: number, root: TrackPoint = track.at(d)): Gait {
  const phi = map.phi(d);
  const feet: Partial<Record<"L" | "R", Foot>> = {};
  const run = gaitRun(track, map, phi);
  let hip = -GAIT_IK.crouch * run;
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
  return { feet, hips: hip, phase: phi, run };
}

function gaitRun(track: Track, map: PhaseMap, phi: number): number {
  const own = runOf(map.duty(phi));
  const c = track.carry;
  if (c?.run === undefined) return own;
  return c.run + (own - c.run) * smooth(clamp01((phi - c.phase) / GAIT_IK.runBlend));
}

export function runArms(p: Pose, phase: number, run: number): void {
  const G = GAIT_IK;
  if (run <= 0) return;
  const s = Math.sin((phase + 0.25) * Math.PI * 2);
  const swing = (1 - G.armRun) * GAIT.arm * s;
  p.joints["upperArm.L"][0] += (G.armBack - swing) * run;
  p.joints["upperArm.R"][0] += (G.armBack + swing) * run;
  p.joints["forearm.L"][0] -= G.elbowRun * run;
  p.joints["forearm.R"][0] -= G.elbowRun * run;
}

export function carryAt(track: Track, map: PhaseMap, d: number, speed: number, reach: number, pivot: number): Carry {
  const G = GAIT_IK;
  const phi = map.phi(d);
  const feet: Carry["feet"] = {};
  for (const [side, sx, offset] of [["L", 1, 0], ["R", -1, 0.5]] as const) {
    const u = (((phi + offset) % 1) + 1) % 1;
    const strike = phi - u;
    const stance = stanceFor(track, map, strike, sx);
    const plant = plantAt(track, map, strike, sx);
    const swing = u < stance ? undefined : swingK(track, map, phi, strike, stance, sx, plant.kind === "start" && strike + G.stance < (track.carry?.start ?? map.start));
    feet[side] = { strike, plant, next: u < stance ? null : footNext(track, map, phi, strike, sx), turn: clamp01(((1 - u) / (1 - stance) - G.landed) / (G.redirect - G.landed)), stance, swing };
  }
  return { phase: phi, start: track.carry?.start ?? map.start, speed, reach, pivot, run: gaitRun(track, map, phi), feet };
}

function footNext(track: Track, map: PhaseMap, phi: number, strike: number, side: 1 | -1): Plant {
  const G = GAIT_IK;
  let next = plantAt(track, map, strike + 1, side);
  if (next.kind === "end" && map.prior && map.settled !== undefined && strike + G.stance < map.settled - (1 - G.stance)) {
    const natural = plantAt(track, map.prior, strike + 1, side);
    const from = map.settled - (1 - G.stance);
    next = mixPlant(natural, next, smooth(clamp01((phi - from) / Math.max(1e-6, strike + 1 - from))));
  }
  const kept = track.carry?.feet[side > 0 ? "L" : "R"];
  if (kept?.next && strike <= kept.strike + 1e-6) {
    const c = track.carry!.phase;
    const by = strike + 1 - (1 - stanceFor(track, map, strike, side)) * G.landed;
    next = mixPlant(kept.next, next, smooth(clamp01((phi - c) / Math.max(1e-6, by - c))));
  }
  return next;
}

export function gaitPhase(distance: number): number {
  return distance / GAIT_IK.stride;
}

function rampShare(total: number, length?: number, least = GAIT_IK.rampMin): number {
  const G = GAIT_IK;
  let r = Math.min(G.ramp / Math.max(total, 1e-6), 0.5);
  if (length !== undefined && total > 0) r = Math.min(r, Math.max(Math.min(least / total, 0.5), 1 - length / total / G.topSpeed));
  return r;
}

export function trapezoid(k: number, total: number, length?: number, least?: number): number {
  const r = rampShare(total, length, least);
  const c = Math.min(1, Math.max(0, k));
  const v = 1 / (1 - r);
  if (c < r) return (v * c * c) / (2 * r);
  if (c > 1 - r) return 1 - (v * (1 - c) * (1 - c)) / (2 * r);
  return v * (c - r / 2);
}

export function trapezoidSpeed(total: number, length: number, least?: number): Speed {
  const r = rampShare(total, length, least);
  const top = length / total / (1 - r);
  const ramp = (top * r * total) / 2;
  return {
    key: `${total.toFixed(4)}:${length.toFixed(4)}:${least ?? ""}`,
    timed: true,
    brisk: least !== undefined,
    at(d: number): number {
      const edge = Math.min(Math.max(d, 0), Math.max(0, length - d));
      if (edge >= ramp) return top;
      return top * Math.sqrt(Math.max(0, edge) / Math.max(1e-9, ramp));
    },
  };
}

export type Profile = { at(k: number): number; speed: Speed };

export function carried(total: number, length: number, v0: number, pivot = 0): Profile | null {
  const td = rampShare(total, length) * total;
  const lift = (ta: number) => (length - (v0 * ta) / 2) / Math.max(1e-6, total - ta / 2 - td / 2);
  const first = Math.min(Math.max(td, pivot * GAIT_IK.pivotRamp), total - td);
  const ta = Math.min(Math.max(first, (lift(first) - v0) / GAIT_IK.carryRise), total - td);
  const top = lift(ta);
  if (!(top > 0) || ta <= 0) return null;
  const a = (top - v0) / ta;
  const sa = v0 * ta + (a * ta * ta) / 2;
  const sd = length - (top * td) / 2;
  return {
    at(k: number): number {
      const t = Math.min(Math.max(k, 0), 1) * total;
      if (t < ta) return (v0 * t + (a * t * t) / 2) / length;
      if (t < total - td) return (sa + top * (t - ta)) / length;
      const r = total - t;
      return (length - (top * r * r) / (2 * td)) / length;
    },
    speed: {
      key: `carry:${total.toFixed(4)}:${length.toFixed(4)}:${v0.toFixed(4)}:${pivot.toFixed(4)}`,
      timed: true,
      at(d: number): number {
        if (d < sa) return Math.sqrt(Math.max(0, v0 * v0 + 2 * a * Math.max(0, d)));
        if (d < sd) return top;
        return top * Math.sqrt(Math.max(0, length - d) / Math.max(1e-9, length - sd));
      },
    },
  };
}
