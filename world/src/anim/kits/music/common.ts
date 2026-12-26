import type { Vec3 } from "../../../character/pose";
import { smooth } from "../../sequence";
import { dirToWorld, toWorld, type Frame, type Hand } from "../../frame";
import { rootLocal } from "../review/common";
import { DIM } from "../../../character/rig";
import { seatHips } from "../../stance";
import { LAP, body, clamp01, lerp3 } from "../kit";
import type { Ctx, FxState, MoveDef, Phase } from "../types";
import { cursor, type Cursor, type Note, type Score } from "./score";

export const PLAY = {
  travel: 0.45,
  attack: 0.07,
  release: 0.12,
  settle: 0.3,
  over: 0.65,
  wrist: 1.6,
  lap: 0.98,
  letGo: 0.6,
};

export type Track = { from: Note | null; to: Note | null; move: number; press: number; c: Cursor };

export function track(s: Score, hand: "L" | "R", beat: number, travel = PLAY.travel, pick?: (n: Note) => boolean): Track {
  const c = cursor(s, hand, beat, pick);
  const span = Math.min(travel, c.until + c.since);
  const move = c.next && c.until < span ? smooth(1 - c.until / span) : 0;
  const attack = smooth(clamp01(c.since / PLAY.attack));
  const dur = c.prev?.dur ?? 0;
  const release = 1 - smooth(clamp01((c.since - (dur - PLAY.release)) / PLAY.release));
  const press = c.prev && c.since < dur ? attack * release : 0;
  return { from: c.prev, to: c.next, move, press, c };
}

export function arc(a: Vec3, b: Vec3, k: number, lift: number): Vec3 {
  const p = lerp3(a, b, k);
  const far = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  return [p[0], p[1] + lift * Math.min(1, far / 0.08) * Math.sin(Math.PI * k), p[2]];
}

export function mixHands(rest: Frame, work: Frame, k: number, lift = 0.06, drop = 0, wide = 0): Frame {
  const q = smooth(clamp01(k));
  for (const side of ["L", "R"] as const) {
    const a = rest.hands[side];
    const b = work.hands[side];
    if (!a || !b) continue;
    const above: Vec3 = [b.p[0], b.p[1] + drop, b.p[2]];
    const p = drop <= 0 ? arc(a.p, b.p, q, lift) : q < PLAY.over ? arc(a.p, above, q / PLAY.over, lift) : lerp3(above, b.p, smooth((q - PLAY.over) / (1 - PLAY.over)));
    const out = dirToWorld(work.heading, [(side === "L" ? 1 : -1) * wide * Math.sin(Math.PI * q), 0, 0]);
    const h: Hand = { ...b, p: [p[0] + out[0], p[1] + out[1], p[2] + out[2]], w: a.w + (b.w - a.w) * q };
    if (a.wrist && b.wrist) h.wrist = lerp3(a.wrist, b.wrist, Math.min(1, q * PLAY.wrist));
    if (a.elbow && b.elbow) h.elbow = lerp3(a.elbow, b.elbow, q);
    work.hands[side] = h;
  }
  if (rest.look && work.look) work.look = { p: lerp3(rest.look.p, work.look.p, q), w: rest.look.w + (work.look.w - rest.look.w) * q };
  else if (work.look) work.look = { ...work.look, w: work.look.w * q };
  return work;
}

export function lapHands(f: Frame, height: number): Frame["hands"] {
  const lap = seatHips(height) + DIM.hipHeight + LAP.up;
  return {
    L: { p: body(f, [LAP.side, lap, LAP.ahead]), w: PLAY.lap, elbow: [0.6, -1, -0.4], wrist: [0.6, 0, -0.2] },
    R: { p: body(f, [-LAP.side, lap, LAP.ahead]), w: PLAY.lap, elbow: [-0.6, -1, -0.4], wrist: [0.6, 0, 0.2] },
  };
}

export function restOf(f: Frame, height: number): Frame {
  return { ...f, hands: lapHands(f, height), look: f.look ? { ...f.look, w: 0 } : null };
}

export function enterTime(enter: number, phase: Phase | "idle", t: number): number {
  if (phase === "loop") return enter;
  if (phase === "enter") return t;
  if (phase === "idle") return 0;
  return enter * (1 - t / enter);
}

export function replay(st: FxState, enter: number): FxState {
  if (st.phase !== "exit" || st.cut) return st;
  return { ...st, phase: "enter", t: enterTime(enter, st.phase, st.t), stopped: null };
}

export function rewound(base: MoveDef, after: (ctx: Ctx, f: Frame) => Frame = (_c, f) => f): MoveDef {
  return {
    ...base,
    exit: base.enter,
    frame: (ctx, phase, t, info) => {
      if (phase !== "exit" || info.cut) return after(ctx, base.frame(ctx, phase, info.cut ? (t / base.enter) * base.exit : t, info));
      return after(ctx, base.frame(ctx, "enter", enterTime(base.enter, phase, t), { ...info, stopped: null }));
    },
  };
}

export function easeHands(f: Frame, from: Frame | null, k: number): Frame {
  if (!from) return f;
  const q = smooth(clamp01(k / PLAY.letGo));
  const rise = (f.rootY ?? 0) + f.body.hips[1] - (from.rootY ?? 0) - from.body.hips[1];
  for (const side of ["L", "R"] as const) {
    const a = from.hands[side];
    if (!a) continue;
    const l = rootLocal(from, a.p);
    const p = toWorld(f, [l[0], l[1] + rise, l[2]]);
    const b = f.hands[side];
    f.hands[side] = b ? { ...b, p: lerp3(p, b.p, q), w: a.w + (b.w - a.w) * q } : { ...a, p, w: a.w * (1 - q) };
  }
  return f;
}

export function sway(beat: number, total: number, amount: number, cycles = 1): number {
  return amount * Math.sin((beat / total) * Math.PI * 2 * cycles);
}
