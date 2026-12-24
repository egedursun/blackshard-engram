import type { Vec3 } from "../../../character/pose";
import { blend, type Frame } from "../../frame";
import { smooth } from "../../sequence";
import { standing } from "../kit";
import type { Ctx, Phase, Stopped } from "../types";

export const IN_PLACE_EYES = 1;
export const REST_HAND = { L: [0.19, 0.9, 0.04] as Vec3, R: [-0.19, 0.9, 0.04] as Vec3, bulge: 0.18 };

export function swing(side: "L" | "R", target: Vec3, k: number): Vec3 {
  const q = smooth(Math.min(1, Math.max(0, k)));
  const p = mixV(REST_HAND[side], target, q);
  p[2] += REST_HAND.bulge * Math.sin(Math.PI * q);
  return p;
}

export function origin(ctx: Ctx, t: number): Frame {
  const f = standing(ctx.origin.x, ctx.origin.y, ctx.origin.heading, t);
  if (ctx.robot) f.eyes = IN_PLACE_EYES;
  return f;
}

export function eased(ctx: Ctx, phase: Phase, t: number, enter: number, exit: number, loop: (t: number) => Frame, stopped: Stopped | null = null): Frame {
  if (phase === "loop") return loop(t);
  const rest = origin(ctx, t);
  const work = loop(phase === "exit" && stopped?.phase === "loop" ? stopped.t : 0);
  if (phase === "enter") return blend(rest, work, smooth(enter > 0 ? t / enter : 1));
  return blend(work, rest, smooth(exit > 0 ? t / exit : 1));
}

export function mixV(a: Vec3, b: Vec3, k: number): Vec3 {
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
}

export function hash(n: number): number {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}
