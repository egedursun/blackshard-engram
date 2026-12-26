import { THROW } from "./rules";

export type Thrown = { power: number; timing: number; clean: boolean };

export function meterAt(heldS: number): number {
  const k = (Math.max(0, heldS) / THROW.fill) % 2;
  return k <= 1 ? k : 2 - k;
}

export function throwOf(level: number): Thrown {
  const v = Math.max(0, Math.min(1, level));
  const [lo, hi] = THROW.band;
  if (v >= lo && v <= hi) return { power: v, timing: 0, clean: true };
  const miss = v < lo ? lo - v : v - hi;
  const ms = THROW.window + miss * THROW.msPerMiss;
  return { power: v, timing: v < lo ? -ms : ms, clean: false };
}
