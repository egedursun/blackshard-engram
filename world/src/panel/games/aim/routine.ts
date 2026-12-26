import { ROUTINE } from "./rules";
import { seeded } from "./sway";

export type Step = { name: string; from: number; to: number };

export type Routine = { steps: Step[]; release: number; total: number };

export function hashOf(...parts: number[]): number {
  let h = 2166136261;
  for (const p of parts) {
    h ^= Math.round(p) & 0xffffffff;
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function build(plan: Record<string, [number, number]>, order: string[], seed: number, flight: number, flightAfter: string): Routine {
  const rnd = seeded(seed);
  const steps: Step[] = [];
  let t = 0;
  let release = 0;
  for (const name of order) {
    if (name === "flight") {
      steps.push({ name, from: t, to: t + flight });
      t += flight;
      continue;
    }
    const [lo, hi] = plan[name];
    const d = lo + (hi - lo) * rnd();
    steps.push({ name, from: t, to: t + d });
    t += d;
    if (name === flightAfter) release = t;
  }
  return { steps, release, total: t };
}

export function dartsRoutine(seed: number, flight: number): Routine {
  return build(ROUTINE.darts, ["settle", "aim", "pause", "draw", "push", "flight", "beat"], seed, flight, "push");
}

export function followRoutine(seed: number, flight: number): Routine {
  return build(ROUTINE.follow, ["aim", "pause", "flight", "beat"], seed, flight, "pause");
}

export function bowRoutine(seed: number, flight: number): Routine {
  return build(ROUTINE.archery, ["nock", "raise", "draw", "hold", "loose", "flight", "beat"], seed, flight, "loose");
}

export function stepAt(r: Routine, t: number): { name: string; k: number } {
  for (const s of r.steps) if (t < s.to) return { name: s.name, k: s.to > s.from ? Math.max(0, (t - s.from) / (s.to - s.from)) : 1 };
  const last = r.steps[r.steps.length - 1];
  return { name: last.name, k: 1 };
}

export function ease(k: number): number {
  const c = Math.min(1, Math.max(0, k));
  return c * c * (3 - 2 * c);
}
