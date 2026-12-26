import type { Frame } from "../../frame";
import { clamp01, smooth } from "../kit";
import type { Ctx, Info, MoveDef, Phase } from "../types";

export type View = { face: number; open: number; upright: number };

export const SIGHT = { ramp: 0.35, look: 0.9 };

export function inWindows(windows: [number, number][], t: number): boolean {
  return windows.some(([a, b]) => t >= a && t < b);
}

export function openness(windows: [number, number][], loop: number, t: number): number {
  if (inWindows(windows, t)) return 0;
  let d = Infinity;
  for (const [a, b] of windows)
    for (const e of [a, b, a + loop, b - loop]) d = Math.min(d, Math.abs(t - e));
  return smooth(clamp01(d / SIGHT.ramp));
}

export function sighted(frame: MoveDef["frame"], view: View, windows: [number, number][], loop: number, enter: number): MoveDef["frame"] {
  return (ctx: Ctx, phase: Phase, t: number, info: Info): Frame => {
    const f = frame(ctx, phase, t, info);
    if (phase === "exit") return f;
    const e = phase === "enter" ? smooth(clamp01(t / enter)) : 1;
    const w = e * openness(windows, loop, phase === "enter" ? 0 : t);
    f.face = view.face * w;
    f.open = view.open * e;
    f.upright = view.upright * e;
    if (f.look && w < 1) f.look = { ...f.look, w: f.look.w + (SIGHT.look - f.look.w) * (1 - w) };
    return f;
  };
}
