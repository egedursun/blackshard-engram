import type { Foot } from "./frame";
import { ANKLE } from "./ik";
import { smooth } from "./sequence";

export const GAIT_IK = {
  stride: 1.4,
  stance: 0.58,
  front: 0.33,
  heel: 0.085,
  lift: 0.07,
  hipDrop: 0.055,
  width: 0.1,
  toeOff: 0.55,
  strike: 0.22,
  strikeSpan: 0.18,
  rollFrom: 0.55,
  ramp: 0.28,
  lead: 0.05,
  settle: 0.12,
  land: 0.97,
};

export function gaitPhase(distance: number): number {
  return distance / GAIT_IK.stride;
}

const SOLE_Y = -0.061;
const HEEL_Z = -0.06;
const TOE_Z = 0.15;

function pivot(contactZ: number, localZ: number, theta: number): { z: number; y: number } {
  const c = Math.cos(theta);
  const sn = Math.sin(theta);
  const ry = SOLE_Y * c - localZ * sn;
  const rz = SOLE_Y * sn + localZ * c;
  return { z: contactZ - rz, y: -ry };
}

function stanceAt(k: number): { z: number; y: number; toe: number } {
  const G = GAIT_IK;
  const flat = G.front - G.stride * G.stance * k;
  if (k < G.strikeSpan) {
    const theta = -G.strike * (1 - smooth(k / G.strikeSpan));
    const p = pivot(flat + HEEL_Z, HEEL_Z, theta);
    return { z: p.z, y: p.y, toe: theta };
  }
  if (k > G.rollFrom) {
    const theta = G.toeOff * smooth((k - G.rollFrom) / (1 - G.rollFrom));
    const p = pivot(flat + TOE_Z, TOE_Z, theta);
    return { z: p.z, y: p.y, toe: theta };
  }
  return { z: flat, y: -SOLE_Y, toe: 0 };
}

function footAt(u: number): { z: number; y: number; toe: number } {
  const G = GAIT_IK;
  if (u < G.stance) return stanceAt(u / G.stance);
  const k = (u - G.stance) / (1 - G.stance);
  const from = stanceAt(1);
  const to = stanceAt(0);
  const e = smooth((k - G.lead) / (1 - G.lead - G.settle));
  return {
    z: from.z + (to.z - from.z) * e,
    y: from.y + (to.y - from.y) * smooth(k) + G.lift * Math.sin(Math.PI * Math.min(1, k / G.land)),
    toe: from.toe + (to.toe - from.toe) * smooth(k * 1.2),
  };
}

export function gaitFeet(distance: number, amount: number): Partial<Record<"L" | "R", Foot>> {
  const G = GAIT_IK;
  const phase = gaitPhase(distance);
  const out: Partial<Record<"L" | "R", Foot>> = {};
  for (const [side, offset, sx] of [["L", 0, 1], ["R", 0.5, -1]] as const) {
    const u = (((phase + offset) % 1) + 1) % 1;
    const f = footAt(u);
    const a = Math.max(0, Math.min(1, amount));
    out[side] = { p: [sx * G.width, ANKLE + (f.y - ANKLE) * a, f.z * a], knee: [sx * 0.08, 0, 1], toe: f.toe * a };
  }
  return out;
}

export function gaitHips(amount: number, distance: number): number {
  const G = GAIT_IK;
  const bob = 0.012 * Math.cos(gaitPhase(distance) * Math.PI * 4);
  return (-G.hipDrop + bob) * Math.max(0, Math.min(1, amount));
}

export function trapezoid(k: number, total: number): number {
  const r = Math.min(GAIT_IK.ramp / Math.max(total, 1e-6), 0.5);
  const c = Math.min(1, Math.max(0, k));
  const v = 1 / (1 - r);
  if (c < r) return (v * c * c) / (2 * r);
  if (c > 1 - r) return 1 - (v * (1 - c) * (1 - c)) / (2 * r);
  return v * (c - r / 2);
}
