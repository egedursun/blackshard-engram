import { SEAT_HEIGHT } from "../../items/furniture";
import { extrasOf } from "../../items/catalog";
import { forwardOf, rightOf } from "../../layout";
import { blend, type Frame } from "../frame";
import { nudge } from "../stance";
import { angleLerp } from "../path";
import { smooth } from "../sequence";
import { SIT, atStand, body, clamp01, ramp, seated, sitPhase, standing, stepBetween, type Seat } from "./kit";
import type { FxState, Info, Live, Origin, Phase, Spot, Stopped } from "./types";

export const DESK_SIT = {
  enter: 2.6,
  exit: 2.6,
  outGap: 0.41,
  side: 0.58,
  sideBack: 0.0,
  beckon: { up: 1.12, out: 0.12, ahead: 0.32 },
  workGap: 0.19,
  steps: { side: 0.15, pull: 0.38, sit: 0.72 },
  leave: { rise: 0.36, side: 0.6, push: 0.8 },
  cut: { up: 0.3, late: 0.5, lateSide: 0.56, lateBack: 0.62, side: 0.5, slow: 0.68, back: 0.72, clear: 0.25, home: [0.5, 0.72] as [number, number], step: 0.06, wide: 0.58 },
  blend: 0.25,
};

export type ChairPlan = { tucked: Origin; out: Origin; work: Origin; side: Origin; height: number; cutSide?: 1 | -1; cutWide?: number };

export function chairPlan(s: Spot, extra = 0, height = SEAT_HEIGHT, workGap = DESK_SIT.workGap, outGap = DESK_SIT.outGap): ChairPlan {
  const e = extrasOf(s.place)[extra];
  if (!e) throw new Error(`${s.id} has no chair ${extra}`);
  const heading = e.yaw;
  const f = forwardOf(heading);
  const r = rightOf(heading);
  const work = { x: s.pose.x + f.x * workGap, y: s.pose.y + f.y * workGap, heading };
  const out = { x: s.pose.x - f.x * outGap, y: s.pose.y - f.y * outGap, heading };
  const side = { x: s.pose.x - f.x * DESK_SIT.sideBack - r.x * DESK_SIT.side, y: s.pose.y - f.y * DESK_SIT.sideBack - r.y * DESK_SIT.side, heading };
  return { tucked: { x: e.x, y: e.z, heading: e.yaw }, out, work, side, height };
}

function lerpOrigin(a: Origin, b: Origin, k: number): Origin {
  return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, heading: angleLerp(a.heading, b.heading, k) };
}

export function seatedAt(st: Stopped | null, enter: number, exit: number): boolean {
  if (!st) return true;
  if (st.phase === "loop") return true;
  if (st.phase === "enter") return enter <= 0 || st.t / enter >= DESK_SIT.steps.pull;
  return exit <= 0 || st.t / exit < exitSpans().up;
}

function riseOf(st: Stopped | null, enter: number): number {
  const S = DESK_SIT.steps;
  const C = DESK_SIT.cut;
  if (!st || st.phase !== "enter" || enter <= 0) return C.side;
  const k = st.t / enter;
  if (k < S.pull || k >= S.sit) return C.side;
  return Math.max(C.side, ((k - S.pull) / (S.sit - S.pull)) * C.slow);
}

export function chairAt(plan: ChairPlan, phase: Phase, t: number, enter: number, exit: number, info: Pick<Info, "cut" | "stopped">): Origin {
  const S = DESK_SIT.steps;
  if (phase === "loop") return plan.work;
  if (phase === "enter") {
    const k = enter > 0 ? t / enter : 1;
    if (k < S.side) return plan.tucked;
    if (k < S.pull) return lerpOrigin(plan.tucked, plan.out, smooth((k - S.side) / (S.pull - S.side)));
    if (k < S.sit) return plan.out;
    return lerpOrigin(plan.out, plan.work, smooth((k - S.sit) / (1 - S.sit)));
  }
  const k = exit > 0 ? t / exit : 1;
  if (info.cut) {
    const C = DESK_SIT.cut;
    const at = info.stopped ? chairAt(plan, info.stopped.phase, info.stopped.t, enter, exit, { cut: false, stopped: null }) : plan.work;
    if (!seatedAt(info.stopped, enter, exit)) return info.stopped && info.stopped.phase === "enter" && info.stopped.t / enter < DESK_SIT.steps.side ? plan.tucked : lerpOrigin(at, plan.tucked, smooth((k - 0.2) / 0.8));
    const up = riseOf(info.stopped, enter);
    const home = C.home[0] + up - C.side;
    if (k < home) return lerpOrigin(at, plan.out, smooth(k / (C.clear * (up / C.side))));
    return lerpOrigin(plan.out, plan.tucked, smooth((k - home) / (C.home[1] - C.home[0])));
  }
  const L = DESK_SIT.leave;
  if (k < L.rise) return lerpOrigin(plan.work, plan.out, smooth(k / (L.rise * 0.9)));
  if (k < L.side) return plan.out;
  return lerpOrigin(plan.out, plan.tucked, smooth((k - L.side) / (L.push - L.side)));
}

function exitSpans(): { up: number } {
  return { up: DESK_SIT.leave.rise };
}

function seatOf(plan: ChairPlan, at: Origin): Seat {
  return { x: at.x, y: at.y, heading: at.heading, height: plan.height };
}

export function deskFrame(s: Spot, plan: ChairPlan, phase: Phase, t: number, enter: number, exit: number, info: Info, work: (f: Frame, t: number) => Frame): Frame {
  const S = DESK_SIT.steps;
  const chair = chairAt(plan, phase, t, enter, exit, info);
  if (phase === "loop") return work(seated(seatOf(plan, chair), t), t);
  const stand = atStand(s, t);
  const side = standing(plan.side.x, plan.side.y, plan.side.heading, t);
  const grip = (f: Frame, w: number) => {
    const b = DESK_SIT.beckon;
    const wave = Math.sin(t * 9) * 0.04;
    f.hands.R = { p: body(f, [-b.out, b.up + wave, b.ahead]), w, elbow: [-1, -0.6, -0.2], wrist: [-0.6 + wave * 6, 0, 0.4] };
    f.look = { p: [chair.x, 0.5, chair.y], w: 0.7 * w };
    return f;
  };
  if (phase === "enter") {
    const k = enter > 0 ? t / enter : 1;
    if (k < S.side) return stepBetween(stand, side, k / S.side);
    if (k < S.pull) {
      const q = (k - S.side) / (S.pull - S.side);
      return grip(side, Math.min(1, Math.sin(Math.PI * clamp01(q)) * 1.6));
    }
    if (k < S.sit) return sitPhase(side, seatOf(plan, plan.out), (k - S.pull) / (S.sit - S.pull), t);
    const seatedNow = seated(seatOf(plan, chair), t);
    return blend(seatedNow, work(seated(seatOf(plan, chair), 0), 0), smooth((k - S.sit) / (1 - S.sit)));
  }
  const k = exit > 0 ? t / exit : 1;
  const front = standing(s.pose.x, s.pose.y, plan.work.heading, t);
  if (info.cut) {
    const C = DESK_SIT.cut;
    if (!seatedAt(info.stopped, enter, exit)) {
      const from = info.from;
      const here = from ? standing(from.x, from.y, from.heading, t) : side;
      return stepBetween(here, stand, k);
    }
    const st = info.stopped;
    if (st && st.phase === "enter" && enter > 0 && st.t / enter < DESK_SIT.steps.sit) {
      const s0 = (st.t / enter - S.pull) / (S.sit - S.pull);
      const up = riseOf(st, enter);
      if (k < up) return sitPhase(side, seatOf(plan, plan.out), s0 * (1 - k / up), t);
      if (k < C.back) return side;
      return stepBetween(side, stand, (k - C.back) / (1 - C.back));
    }
    const from = info.stopped ? chairAt(plan, info.stopped.phase, info.stopped.t, enter, exit, { cut: false, stopped: null }) : plan.work;
    if (st && st.phase === "enter") {
      const fr = forwardOf(from.heading);
      const pre = standing(from.x + fr.x * SIT.front, from.y + fr.y * SIT.front, from.heading, t);
      const rr = rightOf(plan.work.heading);
      const ww = (plan.cutSide ?? -1) * C.late;
      const out = standing(pre.x + rr.x * ww, pre.y + rr.y * ww, plan.work.heading, t);
      if (k < C.up) return sitPhase(pre, seatOf(plan, from), 1 - (k / C.up) * (1 - SIT.turnEnd), t);
      if (k < C.lateSide) return stepBetween(pre, out, (k - C.up) / (C.lateSide - C.up));
      if (k < C.lateBack) return out;
      return stepBetween(out, stand, (k - C.lateBack) / (1 - C.lateBack));
    }
    const f = forwardOf(plan.work.heading);
    const r = rightOf(plan.work.heading);
    const w = (plan.cutSide ?? -1) * (plan.cutWide ?? C.wide);
    const aside = standing(s.pose.x + r.x * w - f.x * C.step, s.pose.y + r.y * w - f.y * C.step, plan.work.heading, t);
    if (k < C.side) return rise(seated(seatOf(plan, from), t), aside, k / C.side);
    if (k < C.back) return aside;
    return stepBetween(aside, stand, (k - C.back) / (1 - C.back));
  }
  const L = DESK_SIT.leave;
  if (k < L.rise) return rise(work(seated(seatOf(plan, plan.work), 0), 0), front, k / L.rise);
  if (k < L.side) return stepBetween(front, side, (k - L.rise) / (L.side - L.rise));
  if (k < L.push) {
    const q = (k - L.side) / (L.push - L.side);
    return grip(side, Math.min(1, Math.sin(Math.PI * clamp01(q)) * 1.6));
  }
  return stepBetween(side, stand, ramp(k, L.push, 1));
}

export function rise(sit: Frame, up: Frame, q: number): Frame {
  const k = smooth(clamp01(q));
  const f = blend(sit, up, k);
  const crouch = Math.sin(k * Math.PI);
  nudge(f.body, "spine", 0.3 * crouch);
  nudge(f.body, "chest", 0.1 * crouch);
  nudge(f.body, "head", -0.16 * crouch);
  return f;
}

export function placeChair(live: Live, extra: number, at: Origin): void {
  const h = live.extras[extra];
  if (!h) return;
  h.position.set(at.x, 0, at.y);
  h.rotation.y = at.heading;
}

export { body };

export function chairNow(plan: ChairPlan, st: FxState, enter: number, exit: number): Origin {
  if (st.phase === "idle") return plan.tucked;
  return chairAt(plan, st.phase, st.t, enter, exit, { cut: st.cut, stopped: st.stopped });
}
