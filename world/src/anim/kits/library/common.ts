import * as THREE from "three";
import type { Vec3 } from "../../../character/pose";
import { palmWorld } from "../../../fx/held";
import { toLocal } from "../../../items/place";
import type { Placement } from "../../../items/spec";
import type { Frame, Hand } from "../../frame";
import { atStand, blend, smooth, standing, stepBetween } from "../kit";
import type { Allow, Ctx, FxState, Info, MoveDef, Phase, Spot } from "../types";

export const WORK = {
  enter: 1.0,
  exit: 0.9,
  elbowL: [0.7, -1, -0.3] as Vec3,
  elbowR: [-0.7, -1, -0.3] as Vec3,
};

export type Offset = { right: number; forward: number };

export function offsetPoint(s: Spot, o: Offset): { x: number; y: number } {
  const p = s.front(o.right, 0, o.forward);
  return { x: p[0], y: p[2] };
}

export function workAt(s: Spot, t: number, o: Offset, heading = s.poseLook): Frame {
  const p = offsetPoint(s, o);
  return standing(p.x, p.y, heading, t);
}

export type ToolSpec = {
  id: string;
  item: string;
  loop: number;
  enter?: number;
  exit?: number;
  held?: string | null;
  offset?: Offset;
  facing?: MoveDef["facing"];
  allow?: Allow[];
  heading?: (s: Spot) => number;
  pose(ctx: Ctx, s: Spot, f: Frame, t: number, cycle: number): Frame;
  approach?: { lift: number; back: number; split: number; only?: "L" | "R" };
  exitBlend?: number;
  enterFrame?: (ctx: Ctx, s: Spot, t: number, k: number) => Frame;
  exitFrame?: (ctx: Ctx, s: Spot, t: number, k: number, info: Info) => Frame;
};

export function spotFrom(ctx: Ctx): Spot {
  if (!ctx.spot) throw new Error(`${ctx.move} needs an item`);
  return ctx.spot;
}

export function tool(spec: ToolSpec): MoveDef {
  const enter = spec.enter ?? WORK.enter;
  const exit = spec.exit ?? WORK.exit;
  const off = spec.offset ?? { right: 0, forward: 0 };
  return {
    id: spec.id,
    group: "tool",
    item: spec.item,
    held: spec.held ?? null,
    enter,
    loop: spec.loop,
    exit,
    facing: spec.facing ?? "pose",
    allow: spec.allow,
    exitBlend: spec.exitBlend,
    frame(ctx: Ctx, phase: Phase, t: number, info: Info) {
      const s = spotFrom(ctx);
      const heading = spec.heading ? spec.heading(s) : s.poseLook;
      if (phase === "loop") return spec.pose(ctx, s, workAt(s, t, off, heading), t, info.cycle);
      const a = spec.approach;
      if (phase === "enter") {
        const k = enter > 0 ? t / enter : 1;
        if (spec.enterFrame) return spec.enterFrame(ctx, s, t, k);
        const work = spec.pose(ctx, s, workAt(s, 0, off, heading), 0, 0);
        if (!a) return stepBetween(atStand(s, t), work, k);
        const up = lifted(work, a);
        return k < a.split ? stepBetween(atStand(s, t), up, k / a.split) : blend(up, work, smooth((k - a.split) / (1 - a.split)));
      }
      const k = exit > 0 ? t / exit : 1;
      if (spec.exitFrame) return spec.exitFrame(ctx, s, t, k, info);
      const work = spec.pose(ctx, s, workAt(s, 0, off, heading), 0, info.cycle);
      if (!a) return stepBetween(work, atStand(s, t), k);
      const up = lifted(work, a);
      const back = 1 - a.split;
      return k < back ? blend(work, up, smooth(k / back)) : stepBetween(up, atStand(s, t), (k - back) / a.split);
    },
  };
}

function lifted(f: Frame, a: { lift: number; back: number; only?: "L" | "R" }): Frame {
  const fw = { x: Math.sin(f.heading), y: Math.cos(f.heading) };
  const hands: Frame["hands"] = {};
  for (const side of ["L", "R"] as const) {
    const h = f.hands[side];
    if (h && (!a.only || a.only === side)) hands[side] = { ...h, p: [h.p[0] - fw.x * a.back, h.p[1] + a.lift, h.p[2] - fw.y * a.back] };
    else if (h) hands[side] = h;
  }
  return { ...f, hands };
}

export function reach(p: Vec3, side: "L" | "R", extra: Partial<Hand> = {}): Hand {
  return { p, w: 1, elbow: side === "L" ? WORK.elbowL : WORK.elbowR, ...extra };
}

export function modelPoint(place: Placement, world: THREE.Vector3): THREE.Vector3 {
  const [x, z] = toLocal(place, world.x, world.z);
  return new THREE.Vector3(x, world.y, z);
}

export function palmLocal(place: Placement, st: FxState, side: "L" | "R"): THREE.Vector3 | null {
  if (!st.actor) return null;
  return modelPoint(place, palmWorld(st.actor, side));
}

export function active(st: FxState, ids: string[]): boolean {
  return st.move !== null && ids.includes(st.move) && st.phase !== "idle";
}

export function effect(st: FxState, ramp = 0.35): number {
  if (st.phase === "idle") return 0;
  if (st.phase === "enter") return Math.min(1, Math.max(0, st.k * 2 - 1));
  if (st.phase === "exit") return Math.max(0, 1 - st.k / (st.cut ? 0.6 : 0.7));
  return Math.min(1, st.t / ramp + 1);
}

export function hash(n: number): number {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

export const CROUCH_BACK = 0.35;

export function crouch(f: Frame, depth: number): Frame {
  const h = f.body.hips;
  f.body = { ...f.body, hips: [h[0], h[1] - depth, h[2] - depth * CROUCH_BACK] };
  return f;
}
