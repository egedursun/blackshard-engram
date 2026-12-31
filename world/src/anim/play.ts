import { blend, ELBOW_BACK, ELBOW_DOWN, ELBOW_OUT, type Frame } from "./frame";
import type { Vec3 } from "../character/pose";
import type { TvView } from "../protocol/TvView";
import type { Ctx, MoveDef, Phase, Seats, Staged, Stopped } from "./kits/types";
import { smooth } from "./sequence";

export const CUT_MAX = 1.0;
export const CUT_MIN = 0.8;
export const CUT_SPEED = 0.6;
export const EXIT_BLEND = 0.75;
// How long a lap (a move with a halt table) takes to brake to a stand under the tablet, and to get back up to its pace
// when it laps on (s): a steady deceleration and acceleration, so it covers half that time's distance at its pace
// either way (the server's body/tablet.rs holds it that much further on and shifts its clock by the same).
export const LAP_HALT = 1;
export const HELD_FADE = 0.7;
export const LIT_RAMP = 0.6;
export const CARRY_ON = 0.25;
export const CARRY_PROBE = 1 / 30;
export const CARRY_SPEED = 0.4;

export type Play = { move: MoveDef; ctx: Ctx; start: number; stop: number | null; cut: boolean; skip?: boolean; offset?: number; ramp?: number; fresh?: boolean; seats?: Seats | null; tv?: TvView | null; board?: Staged | null };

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

// Grid samples are shared by every frame drawn near them (a frame needs one new sample every `step` on average),
// and by every play that would draw the same frames: they are keyed by the play's own clock and move and by its whole
// context (each field by value; an object field, such as the board's staging, the dressing's beats or the tablet's
// screen, by identity, as the actor makes a new one whenever it changes), so a sample is never reused for a play it
// was not taken from (a key of a few fields handed one board move's elbow and gaze to the next move at the same
// table), while a context rebuilt with the same contents (a move drawn inside another) still finds them.
const SAMPLES_MAX = 8192;
const sampled = new Map<string, Channels>();
const objectIds = new WeakMap<object, number>();
const ctxKeys = new WeakMap<Ctx, string>();
let nextObject = 0;

function idOf(o: object): number {
  let id = objectIds.get(o);
  if (id === undefined) {
    id = nextObject++;
    objectIds.set(o, id);
  }
  return id;
}

function fieldKey(v: unknown): string {
  if (v === null || v === undefined) return "";
  if (typeof v !== "object") return String(v);
  if (Array.isArray(v)) return `[${v.map(fieldKey).join(",")}]`;
  const id = (v as { id?: unknown }).id;
  if (typeof id === "string") return id;
  const o = v as { x?: unknown; y?: unknown; heading?: unknown };
  if (typeof o.x === "number" && typeof o.y === "number" && typeof o.heading === "number" && Object.keys(v).length === 3) return `${o.x},${o.y},${o.heading}`;
  return `#${idOf(v)}`;
}

function ctxKey(ctx: Ctx): string {
  let k = ctxKeys.get(ctx);
  if (k === undefined) {
    k = Object.keys(ctx)
      .sort()
      .map((f) => `${f}=${fieldKey((ctx as Record<string, unknown>)[f])}`)
      .join("|");
    ctxKeys.set(ctx, k);
  }
  return k;
}

function samplesOf(): Map<string, Channels> {
  if (sampled.size > SAMPLES_MAX) sampled.clear();
  return sampled;
}

// The play's own clock and move (a timing variant of a move is its own definition) and its context.
function playKey(play: Play): string {
  return `${idOf(play.move)}|${play.start}|${play.offset ?? 0}|${play.skip ? 1 : 0}|${ctxKey(play.ctx)}`;
}

function exitChannels(play: Play, info: { cycle: number; cut: boolean; from: Frame; stopped: Stopped }, u: number, n: number): Channels {
  const samples = samplesOf();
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
  const samples = samplesOf();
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
  const x = u / S.step;
  // Two boxes over the grid (sample `n` stands for the cell [n, n + 1) of grid time, so it is centred on `n + 0.5`):
  // - the gaze and the weights (how far each reach is in) on the box that ends one step after `u`, as they were
  //   tuned: a hand that takes hold or lets go ramps from where it was, never half-way in at once;
  // - the arm aims (the wrist, twist and elbow aims) on a box centred on `u`, so an aim the move
  //   keys smoothly (an elbow swung with its hand) is drawn in step with the hand's own target, which is never
  //   averaged (a box behind `u` drew the aims 1.5 steps late, and a raised elbow trailed its hand far enough to swing
  //   13 cm a frame at the wardrobe or in a robot's stretch, or out of the cryo pod's margin). Over the play's first
  //   box the aims ease from the weights' box over to the centred one, so a play still starts on its own first
  //   frame, as the walk or the play before it hands over to it, and the aims never run ahead at its start.
  const weights = cells(x - (S.steps - 1), x + 1, sample);
  const aims = cells(x + 0.5 - S.steps / 2, x + 0.5 + S.steps / 2, sample);
  const centred = smooth(Math.min(1, x / S.steps));
  const total = weights.reduce((n, c) => n + c.w, 0);
  let lw = 0;
  for (const { c, w } of weights) if (c.look && c.look.w > 0) lw += w * c.look.w;
  const out: Frame = { ...f, hands: { ...f.hands } };
  const look = gazeOf(weights) ?? f.look?.p ?? null;
  out.look = lw > 1e-9 && look ? { p: look, w: lw / total } : null;
  for (const side of ["L", "R"] as const) {
    // A hand the move has let go is gone: the solver reaches in full, so a kept hand would hold the arm out.
    const own = f.hands[side];
    if (!own) continue;
    let arm = 0;
    let held = 0;
    for (const { c, w } of weights) {
      const h = c.hands[side];
      if (!h) continue;
      arm += w * Math.min(1, Math.max(0, h.arm ?? h.w));
      held += w;
    }
    const lag = aimsOf(weights, side);
    const mid = aimsOf(aims, side);
    const aim = lag && mid ? { wrist: mixed(lag.wrist, mid.wrist, centred)!, elbow: mixed(lag.elbow, mid.elbow, centred)!, twist: lag.twist + (mid.twist - lag.twist) * centred } : (mid ?? lag);
    if (held <= 0 || !aim) continue;
    // A hand whose wrist the move shakes or flicks keeps that motion as keyed (a 6 Hz shake averages to nothing).
    if (own.keyed) out.hands[side] = { ...own, arm: arm / total, elbow: aim.elbow };
    else out.hands[side] = { ...own, arm: arm / total, ...aim };
  }
  return out;
}

// The grid samples under the box [lo, hi) of grid time, each weighted by how much of its cell the box covers (cells
// before the play's start are its first sample).
function cells(lo: number, hi: number, sample: (n: number) => Channels): { c: Channels; w: number }[] {
  const out: { c: Channels; w: number }[] = [];
  for (let n = Math.floor(lo); n < hi; n++) {
    const w = Math.min(hi, n + 1) - Math.max(lo, n);
    if (w > 1e-12) out.push({ c: sample(Math.max(0, n)), w });
  }
  return out;
}

// Where the gaze looks, averaged over the samples that look (by how much they look), or null when none does.
function gazeOf(box: { c: Channels; w: number }[]): Vec3 | null {
  let aw = 0;
  const lp = [0, 0, 0];
  for (const { c, w } of box) {
    const l = c.look;
    if (!l || l.w <= 0) continue;
    aw += w * l.w;
    for (let i = 0; i < 3; i++) lp[i] += w * l.w * l.p[i];
  }
  return aw > 1e-9 ? [lp[0] / aw, lp[1] / aw, lp[2] / aw] : null;
}

function mixed(a: Vec3 | null, b: Vec3 | null, k: number): Vec3 | null {
  if (!a || !b) return b ?? a;
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
}

// The wrist, twist and elbow aims of a hand averaged over the samples that have it, or null when none has.
function aimsOf(box: { c: Channels; w: number }[], side: "L" | "R"): { wrist: Vec3; elbow: Vec3; twist: number } | null {
  let held = 0;
  const wr = [0, 0, 0];
  const el = [0, 0, 0];
  let tw = 0;
  for (const { c, w } of box) {
    const h = c.hands[side];
    if (!h) continue;
    held += w;
    const hw = h.wrist ?? [0, 0, 0];
    const he = h.elbow ?? ELBOW[side];
    for (let i = 0; i < 3; i++) {
      wr[i] += w * hw[i];
      el[i] += w * he[i];
    }
    tw += w * (h.twist ?? 0);
  }
  if (held <= 0) return null;
  return { wrist: [wr[0] / held, wr[1] / held, wr[2] / held], elbow: [el[0] / held, el[1] / held, el[2] / held], twist: tw / held };
}

const ELBOW: Record<"L" | "R", [number, number, number]> = { L: [ELBOW_OUT, -ELBOW_DOWN, -ELBOW_BACK], R: [-ELBOW_OUT, -ELBOW_DOWN, -ELBOW_BACK] };

function running(play: Play, rel: number): PlayFrame {
  const m = play.move;
  // A play that ramps up (a lap going on from a stand): its clock accelerates steadily from rest over `ramp` seconds,
  // then runs on half that behind (with no ramp, `r < 0` never holds and the clock is `r`). Its move and offset key it in the steady cache: only a resumed play of a move with a halt table ramps.
  const T = play.ramp ?? 0;
  const r = Math.max(0, rel);
  const t = (r < T ? (r * r) / (2 * T) : r - T / 2) + (play.skip ? m.enter : 0) + (play.offset ?? 0);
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
