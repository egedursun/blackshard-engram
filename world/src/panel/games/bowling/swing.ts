import { THROW } from "./rules";

export type Thrown = { power: number; timing: number; clean: boolean };

export function meterAt(heldS: number): number {
  return Math.max(0, Math.min(1, heldS / THROW.fill));
}

export function kmh(power: number): number {
  const [lo, hi] = THROW.speed;
  return Math.round((lo + (hi - lo) * Math.max(0, Math.min(1, power))) * 3.6);
}

export function throwOf(level: number): Thrown {
  const v = Math.max(0, Math.min(1, level));
  if (v <= THROW.over) return { power: v, timing: 0, clean: true };
  return { power: v, timing: THROW.window + (v - THROW.over) * THROW.msPerOver, clean: false };
}
