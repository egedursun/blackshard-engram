import type { Phase, Stopped } from "./types";

export const NAP = {
  settle: 1.6,
  wake: 1.2,
  loop: 5.0,
  sit: 1.8,
  rise: 1.8,
  breath: { chest: 0.035, spine: 0.012, head: 0.02 },
  tilt: { pitch: 0.12, roll: 0.16 },
  recline: { hips: -0.1, spine: -0.1, chest: -0.05, neck: 0.12, head: 0.0 },
  lids: { close: [0.3, 0.8] as [number, number], open: [0, 0.3] as [number, number], cut: [0, 0.15] as [number, number] },
  cut: 0.6,
  ease: { hanging: 1.35 },
  doze: { k: 0.8, enter: [0.6, 1] as [number, number], exit: [0, 0.2] as [number, number] },
  stretch: { span: [0.15, 0.95] as [number, number], side: 0.2, up: 0.6, ahead: 0.1, arch: 0.12 },
  exitBlend: 0.08,
};

export type Spans = { enter: number; exit: number };

export function napSpans(base: Spans): { enter: number; loop: number; exit: number } {
  return { enter: base.enter + NAP.settle, loop: NAP.loop, exit: NAP.wake + base.exit };
}

export function earlyStop(base: Spans, stopped: Stopped | null): boolean {
  return !!stopped && stopped.phase === "enter" && stopped.t < base.enter;
}

export function baseExitTime(base: Spans, t: number, stopped: Stopped | null, cut: boolean): number | null {
  if (cut || earlyStop(base, stopped)) return (t * base.exit) / (NAP.wake + base.exit);
  return t < NAP.wake ? null : t - NAP.wake;
}

export function baseStop(base: Spans, stopped: Stopped | null): Stopped | null {
  return earlyStop(base, stopped) ? stopped : { phase: "loop" as Phase, t: 0 };
}
