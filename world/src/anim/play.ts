import { blend, ELBOW_BACK, ELBOW_DOWN, ELBOW_OUT, type Frame } from "./frame";
import type { Vec3 } from "../character/pose";
import type { TvView } from "../protocol/TvView";
import type { Ctx, MoveDef, Phase, Seats, Staged, Stopped } from "./kits/types";
import { smooth } from "./sequence";

export const CUT_MAX = 1.0;
export const CUT_MIN = 0.8;
export const CUT_SPEED = 0.6;
export const EXIT_BLEND = 0.75;
export const HELD_FADE = 0.7;
export const LIT_RAMP = 0.6;
export const CARRY_ON = 0.25;
export const CARRY_PROBE = 1 / 30;
export const CARRY_SPEED = 0.4;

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

// The move's own frame at play time `t` (enter, then loops).
function raw(play: Play, t: number): Frame {
  const m = play.move;
  if (t < m.enter) return m.frame(play.ctx, "enter", t, { cycle: 0, cut: false, from: null, stopped: null });
  const lt = t - m.enter;
  const cycle = Math.floor(lt / m.loop);
  return loopFrame(play, lt - cycle * m.loop, cycle);
}

// The gaze and the arms' hand-over channels, low-passed in play time. A move switches where it looks, or lets a
// hand take hold or let go, from one frame to the next (its look target, its look and reach weights, its wrist,
// twist and elbow aims are set per stage), and the head or the arm popped there. These channels are averaged over
// a moving box of `STEADY.steps` grid samples `STEADY.step` seconds apart, centred on `t`, its two ends weighted by
// where `t` falls between grid points (as the drones' heading is), so a step becomes a ramp of `steps * step` seconds
// that is a continuous function of time, and a channel keyed smoothly is drawn in time with the hand. The hand's own
// target is never averaged: a hand still lands where the move puts it.
export const STEADY = { step: 0.04, steps: 4 };

export type Channels = { look: Frame["look"]; hands: Frame["hands"] };

// Grid samples are shared by every frame drawn near them (a frame needs one new sample every `step` on average).
// They are kept per play context: a move's frames read the whole context (the board's staging, the dressing's
// beats, the tablet's screen, the body and its build, the spot's copy), and the actor makes a new context whenever
// any of it changes, so a sample is never reused for a play it was not taken from (a key of a few of its fields
// handed one board move's elbow and gaze to the next move at the same table, one body's to the other's).
const SAMPLES_MAX = 8192;
const sampled = new WeakMap<Ctx, Map<string, Channels>>();
const moveIds = new WeakMap<MoveDef, number>();
let nextMove = 0;

function samplesOf(play: Play): Map<string, Channels> {
  let s = sampled.get(play.ctx);
  if (!s) {
    s = new Map();
    sampled.set(play.ctx, s);
  }
  if (s.size > SAMPLES_MAX) s.clear();
  return s;
}

// The play's own clock and move within its context (a timing variant of a move is its own definition).
function playKey(play: Play): string {
  let id = moveIds.get(play.move);
  if (id === undefined) {
    id = nextMove++;
    moveIds.set(play.move, id);
  }
  return `${id}|${play.start}|${play.offset ?? 0}|${play.skip ? 1 : 0}`;
}

function exitChannels(play: Play, info: { cycle: number; cut: boolean; from: Frame; stopped: Stopped }, u: number, n: number): Channels {
  const samples = samplesOf(play);
  const key = `${playKey(play)}|x${play.stop}|${play.cut ? 1 : 0}|${play.fresh ? 1 : 0}|${n}`;
  let c = samples.get(key);
  if (!c) {
    // A copy of the stop frame, so a move whose exit writes into `info.from` never changes the real exit's frames.
    const from = { ...info.from, held: info.from.held.map((h) => ({ ...h })), hands: { ...info.from.hands }, feet: { ...info.from.feet } };
    const f = play.move.frame(play.ctx, "exit", u, { ...info, from });
    c = { look: f.look, hands: f.hands };
    samples.set(key, c);
  }
  return c;
}

function channels(play: Play, n: number): Channels {
  const samples = samplesOf(play);
  const key = `${playKey(play)}|${n}`;
  let c = samples.get(key);
  if (!c) {
    const f = raw(play, n * STEADY.step);
    c = { look: f.look, hands: f.hands };
    samples.set(key, c);
  }
  return c;
}

function steady(play: Play, t: number, f: Frame): Frame {
  return steadied(f, t, (n) => channels(play, n));
}

// `f` (the frame at time `u` of any pure frame function) with its gaze and arm hand-over channels averaged over the
// moving box of grid samples `sample(n)` (the channels at time `n * STEADY.step`); see STEADY.
export function steadied(f: Frame, u: number, sample: (n: number) => Channels): Frame {
  const S = STEADY;
  // The box is centred on `u` (its samples run from `steps / 2` before it to `steps / 2` after), so a channel the
  // move keys smoothly (an elbow aim swung with its hand) is drawn in step with the hand's own target, which is never
  // averaged: a box ending at `u` drew those channels 1.5 steps late, and a raised elbow trailed its hand far enough
  // to swing 13 cm a frame (the wardrobe's, a robot's stretch) or out of the cryo pod's margin.
  const mid = u + ((S.steps - 1) / 2) * S.step;
  const g0 = Math.floor(mid / S.step) * S.step;
  const a = (mid - g0) / S.step;
  const at: { c: Channels; w: number }[] = [];
  for (let k = S.steps - 1; k >= -1; k--) {
    const w = k === -1 ? a : k === S.steps - 1 ? 1 - a : 1;
    if (w <= 0) continue;
    at.push({ c: sample(Math.max(0, Math.round(g0 / S.step) - k)), w });
  }
  const total = at.reduce((n, x) => n + x.w, 0);
  let lw = 0;
  const lp = [0, 0, 0];
  for (const { c, w } of at) {
    const l = c.look;
    if (!l || l.w <= 0) continue;
    lw += w * l.w;
    for (let i = 0; i < 3; i++) lp[i] += w * l.w * l.p[i];
  }
  const out: Frame = { ...f, hands: { ...f.hands } };
  out.look = lw > 1e-9 ? { p: [lp[0] / lw, lp[1] / lw, lp[2] / lw], w: lw / total } : null;
  for (const side of ["L", "R"] as const) {
    let arm = 0;
    let held = 0;
    const wr = [0, 0, 0];
    const el = [0, 0, 0];
    let tw = 0;
    for (const { c, w } of at) {
      const h = c.hands[side];
      if (!h) continue;
      const k = w * Math.min(1, Math.max(0, h.arm ?? h.w));
      arm += k;
      held += w;
      const hw = h.wrist ?? [0, 0, 0];
      const he = h.elbow ?? ELBOW[side];
      for (let i = 0; i < 3; i++) {
        wr[i] += w * hw[i];
        el[i] += w * he[i];
      }
      tw += w * (h.twist ?? 0);
    }
    // A hand the move has let go is gone: the solver reaches in full, so a kept hand would hold the arm out.
    const own = f.hands[side];
    if (held <= 0 || !own) continue;
    const elbow: Vec3 = [el[0] / held, el[1] / held, el[2] / held];
    // A hand whose wrist the move shakes or flicks keeps that motion as keyed (a 6 Hz shake averages to nothing).
    if (own.keyed) out.hands[side] = { ...own, arm: arm / total, elbow };
    else out.hands[side] = { ...own, arm: arm / total, wrist: [wr[0] / held, wr[1] / held, wr[2] / held], elbow, twist: tw / held };
  }
  return out;
}

const ELBOW: Record<"L" | "R", [number, number, number]> = { L: [ELBOW_OUT, -ELBOW_DOWN, -ELBOW_BACK], R: [-ELBOW_OUT, -ELBOW_DOWN, -ELBOW_BACK] };

function running(play: Play, rel: number): PlayFrame {
  const m = play.move;
  const t = Math.max(0, rel) + (play.skip ? m.enter : 0) + (play.offset ?? 0);
  const lit = smooth(t / LIT_RAMP);
  const frame = steady(play, t, raw(play, t));
  if (t < m.enter) return { frame: faced(m, frame, smooth(t / m.enter)), phase: "enter", t, cycle: 0, k: m.enter > 0 ? t / m.enter : 1, cut: false, lit, stopped: null, after: 0 };
  const lt = t - m.enter;
  const cycle = Math.floor(lt / m.loop);
  const ct = lt - cycle * m.loop;
  return { frame: faced(m, frame, 1), phase: "loop", t: ct, cycle, k: ct / m.loop, cut: false, lit, stopped: null, after: 0 };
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
  // The exit's own frames are steadied in exit time as the enter and the loops are, on a grid of STEADY.step real
  // seconds (an exit squeezed into a cut runs its timeline faster).
  const du = span > 0 ? (STEADY.step * m.exit) / span : STEADY.step;
  const exitAt = (u: number) => {
    const f = m.frame(play.ctx, "exit", u, info);
    const g = du > 0 && m.exit > 0 ? steadied(f, (u / du) * STEADY.step, (n) => exitChannels(play, info, Math.min(m.exit, n * du), n)) : f;
    return g;
  };
  if (span <= 0 || dt >= span) {
    const end = exitAt(m.exit);
    if (cut && !keepsHeld(m)) end.held = [];
    return { frame: end, phase: "done", t: m.exit, cycle, k: 1, cut, lit: 0, stopped, after: dt - span };
  }
  const k = dt / span;
  const target = exitAt(k * m.exit);
  // The exit blends from the play as it goes on, slowing to a halt over `CARRY_ON` (or the blend, if shorter): a
  // play stopped while it moves (a cut in the middle of an enter's walk, a loop's swing) never freezes on the frame it
  // was stopped at, so the body neither stops dead nor stands still for a frame before the exit takes over.
  // A play stopped in its enter carries on no further than the enter's end: the loop's own motion is not the walk or
  // the gesture the body was in.
  const room = from.phase === "enter" ? Math.max(0, 2 * (m.enter - from.t)) : Infinity;
  // Only a body walking somewhere carries on (a cut in the middle of an enter's walk: a gait frame, its root on the
  // move); a pose moving in place or a swim stroke is blended from where it stopped, as the exit expects.
  const before = from.frame.planted ? running(play, Math.max(0, sr - CARRY_PROBE)).frame : from.frame;
  const moving = !!from.frame.planted && Math.hypot(from.frame.x - before.x, from.frame.y - before.y) / CARRY_PROBE > CARRY_SPEED;
  const carry = moving ? Math.min(CARRY_ON, span * (m.exitBlend ?? EXIT_BLEND), room) : 0;
  const on = Math.min(dt, carry);
  // Only the motion carries on: the props stay as they were at the stop (the exit's own fades take them from there).
  const source = carry > 0 && on > 0 ? { ...running(play, sr + on - (on * on) / (2 * carry)).frame, held: from.frame.held } : from.frame;
  const w = smooth(Math.min(1, k / (m.exitBlend ?? EXIT_BLEND)));
  const f = blend(source, target, w);
  // The heading turns the way it turns from the stop frame, so a play that turned on a little after the stop never
  // swings the exit round the other way where its target is half a turn off.
  if (carry > 0) {
    const h0 = from.frame.heading;
    const a = h0 + wrapAngle(source.heading - h0);
    const b = h0 + wrapAngle(target.heading - h0);
    f.heading = a + (b - a) * w;
  }
  if (cut && !keepsHeld(m)) {
    const fade = 1 - smooth(k / HELD_FADE);
    f.held = f.held.map((h) => ({ ...h, opacity: h.opacity * fade })).filter((h) => h.opacity > 0.001);
  }
  return { frame: f, phase: "exit", t: k * m.exit, cycle, k, cut, lit: litFrom * (1 - smooth(k)), stopped, after: 0 };
}

function wrapAngle(a: number): number {
  return Math.atan2(Math.sin(a), Math.cos(a));
}

export function playEnd(play: Play): number | null {
  return play.stop === null ? null : play.stop + spanOf(play);
}
