import { blend, type Frame } from "./frame";
import type { TvView } from "../protocol/TvView";
import type { Ctx, MoveDef, Phase, Seats, Staged, Stopped } from "./kits/types";
import { smooth } from "./sequence";

export const CUT_MAX = 1.0;
export const CUT_MIN = 0.8;
export const CUT_SPEED = 0.6;
export const EXIT_BLEND = 0.75;
export const HELD_FADE = 0.7;
export const LIT_RAMP = 0.6;

export type Play = { move: MoveDef; ctx: Ctx; start: number; stop: number | null; cut: boolean; skip?: boolean; offset?: number; fresh?: boolean; seats?: Seats | null; tv?: TvView | null; board?: Staged | null };

export type PlayFrame = { frame: Frame; phase: Phase | "done"; t: number; cycle: number; k: number; cut: boolean; lit: number; stopped: Stopped | null; after: number };

export function cutSeconds(m: Pick<MoveDef, "exit">): number {
  return Math.min(CUT_MAX, Math.max(CUT_MIN, m.exit * CUT_SPEED));
}

export const FRESH_CUT = 0.25;

export function spanOf(play: Play): number {
  const span = exitSeconds(play.move, play.cut);
  if (!play.fresh || !play.cut || play.stop === null || play.skip) return span;
  return Math.min(span, Math.max(FRESH_CUT, play.stop - play.start));
}

// A move that walks out to its stops carries what it holds back to where it came from and puts it there itself (a
// park trip's book goes back on the shelf), so a cut never fades it: it stays solid in hand until the put-back.
export function keepsHeld(m: Pick<MoveDef, "walkOut" | "stops">): boolean {
  return !!m.walkOut && !!m.stops?.length;
}

export function exitSeconds(m: Pick<MoveDef, "exit" | "walkOut">, cut: boolean): number {
  return cut && !m.walkOut ? cutSeconds(m) : m.exit;
}

export const SEAM = { share: 0.15, max: 0.3, place: 0.012, angle: 0.03 };

export function loopFrame(play: Play, ct: number, cycle: number): Frame {
  const m = play.move;
  const f = m.frame(play.ctx, "loop", ct, { cycle, cut: false, from: null, stopped: null });
  const w = Math.min(SEAM.max, m.loop * SEAM.share);
  if (ct <= m.loop - w) return f;
  const next = m.frame(play.ctx, "loop", 0, { cycle: cycle + 1, cut: false, from: null, stopped: null });
  if (seamless(m.frame(play.ctx, "loop", m.loop, { cycle, cut: false, from: null, stopped: null }), next)) return f;
  return blend(f, next, smooth((ct - (m.loop - w)) / w));
}

function seamless(a: Frame, b: Frame): boolean {
  if (Math.hypot(a.x - b.x, a.y - b.y) > SEAM.place || Math.abs(Math.atan2(Math.sin(a.heading - b.heading), Math.cos(a.heading - b.heading))) > SEAM.angle) return false;
  for (const k of Object.keys(a.body.joints) as (keyof Frame["body"]["joints"])[]) {
    const p = a.body.joints[k];
    const q = b.body.joints[k];
    if (Math.abs(p[0] - q[0]) > SEAM.angle || Math.abs(p[1] - q[1]) > SEAM.angle || Math.abs(p[2] - q[2]) > SEAM.angle) return false;
  }
  for (const side of ["L", "R"] as const) {
    const p = a.hands[side];
    const q = b.hands[side];
    if (!p !== !q) return false;
    if (p && q && (Math.hypot(p.p[0] - q.p[0], p.p[1] - q.p[1], p.p[2] - q.p[2]) > SEAM.place || Math.abs(p.w - q.w) > 0.05)) return false;
  }
  return true;
}

function faced(m: MoveDef, f: Frame, w: number): Frame {
  if (m.face) f.face = w * m.face;
  if (m.open) f.open = w * m.open;
  if (m.upright) f.upright = w * m.upright;
  return f;
}

function running(play: Play, rel: number): PlayFrame {
  const m = play.move;
  const t = Math.max(0, rel) + (play.skip ? m.enter : 0) + (play.offset ?? 0);
  const lit = smooth(t / LIT_RAMP);
  if (t < m.enter) return { frame: faced(m, m.frame(play.ctx, "enter", t, { cycle: 0, cut: false, from: null, stopped: null }), smooth(t / m.enter)), phase: "enter", t, cycle: 0, k: m.enter > 0 ? t / m.enter : 1, cut: false, lit, stopped: null, after: 0 };
  const lt = t - m.enter;
  const cycle = Math.floor(lt / m.loop);
  const ct = lt - cycle * m.loop;
  return { frame: faced(m, loopFrame(play, ct, cycle), 1), phase: "loop", t: ct, cycle, k: ct / m.loop, cut: false, lit, stopped: null, after: 0 };
}

export function playAt(play: Play, time: number): PlayFrame {
  const rel = time - play.start;
  if (play.stop === null || time < play.stop) return running(play, rel);
  const m = play.move;
  const sr = Math.max(0, play.stop - play.start);
  const from = running(play, sr);
  const span = spanOf(play);
  const dt = time - play.stop;
  const cycle = from.cycle;
  const stopped = { phase: from.phase === "done" ? ("exit" as const) : from.phase, t: from.t };
  const cut = play.cut || from.phase === "enter";
  const info = { cycle, cut, from: from.frame, stopped };
  const litFrom = from.lit;
  if (span <= 0 || dt >= span) {
    const end = m.frame(play.ctx, "exit", m.exit, info);
    if (cut && !keepsHeld(m)) end.held = [];
    return { frame: end, phase: "done", t: m.exit, cycle, k: 1, cut, lit: 0, stopped, after: dt - span };
  }
  const k = dt / span;
  const target = m.frame(play.ctx, "exit", k * m.exit, info);
  const f = blend(from.frame, target, smooth(Math.min(1, k / (m.exitBlend ?? EXIT_BLEND))));
  if (cut && !keepsHeld(m)) {
    const fade = 1 - smooth(k / HELD_FADE);
    f.held = f.held.map((h) => ({ ...h, opacity: h.opacity * fade })).filter((h) => h.opacity > 0.001);
  }
  return { frame: f, phase: "exit", t: k * m.exit, cycle, k, cut, lit: litFrom * (1 - smooth(k)), stopped, after: 0 };
}

export function playEnd(play: Play): number | null {
  return play.stop === null ? null : play.stop + spanOf(play);
}
