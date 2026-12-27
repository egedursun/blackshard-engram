import type * as THREE from "three";
import type { Vec3 } from "../../../character/pose";
import { toWorld, type Frame, type Hand } from "../../frame";
import { smooth } from "../../sequence";
import { clamp01 } from "../kit";
import { deskChair, deskMove, type DeskOpts, type Work } from "../review/common";
import { fadeHeld } from "../private/util";
import { show } from "../salon/common";
import type { Ctx, FxState, Info, Live, MoveDef, Phase, Spot } from "../types";

export const HOBBY = {
  desk: { workGap: 0.19, extraIn: 0.6, extraOut: 0.5 } as DeskOpts,
  wheel: { workGap: 0, extraIn: 0.6, extraOut: 0.5, flip: true, feet: 0.2, spread: 0.4 } as DeskOpts,
  build: 2,
  fadeOut: 0.6,
};

export function deskHobby(id: string, item: string, loop: number, work: Work, opts: DeskOpts = HOBBY.desk, extra: Partial<MoveDef> = {}): MoveDef {
  return deskMove(id, item, loop, opts, work, {}, { group: "idle_time", ...extra });
}

export function faded(m: MoveDef): MoveDef {
  return { ...m, frame: fadeHeld(m.frame) };
}

export function hobbyChair(live: Live, st: FxState, s: Spot, opts: DeskOpts = HOBBY.desk): void {
  deskChair(live, st, s, opts);
}

export function built(loop: number, phase: Phase | "idle", t: number, cycle: number, stopped: { phase: Phase; t: number } | null, cycles = HOBBY.build): number {
  if (phase === "idle") return 0;
  if (phase === "enter") return 0;
  if (phase === "loop") return clamp01((cycle * loop + t) / (cycles * loop));
  if (!stopped || stopped.phase === "enter") return stopped ? 0 : 1;
  if (stopped.phase === "loop") return clamp01((cycle * loop + stopped.t) / (cycles * loop));
  return 1;
}

export function builtOf(m: MoveDef, st: FxState, cycles = HOBBY.build): number {
  return built(m.loop, st.phase, st.t, st.cycle, st.stopped, cycles);
}

export function builtIn(m: MoveDef, phase: Phase, t: number, info: Info, cycles = HOBBY.build): number {
  return built(m.loop, phase, t, info.cycle, info.stopped, cycles);
}

export function active(st: FxState, ids: string[]): boolean {
  return !!st.move && ids.includes(st.move) && st.phase !== "idle";
}

export function outFade(st: FxState): number {
  if (st.phase !== "exit") return 1;
  return 1 - smooth(clamp01(st.k / HOBBY.fadeOut));
}

export function reveal(parts: THREE.Object3D[], n: number, opacity = 1): void {
  parts.forEach((p, k) => show(p, k < n, opacity));
}

export function local(f: Frame, x: number, y: number, z: number): Vec3 {
  return toWorld(f, [x, y, z]);
}

export function grip(p: Vec3, w = 1, extra: Partial<Hand> = {}): Hand {
  return { p, w, ...extra };
}

export function wave(t: number, period: number, phase = 0): number {
  return Math.sin((t / period + phase) * Math.PI * 2);
}

export function parts(live: Live, prefix: string, n: number): THREE.Object3D[] {
  const out: THREE.Object3D[] = [];
  for (let k = 0; k < n; k++) {
    const p = live.part(`${prefix}${k}`);
    if (p) out.push(p);
  }
  return out;
}

export type { Ctx, Info, Phase, Spot, Work };
