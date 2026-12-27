import type { Vec3 } from "../../../character/pose";
import { HOBBY_DIMS } from "../../../items/hobby/rules";
import { PEDESTAL } from "../../../items/hobby/floor";
import { JUGGLE_BALL } from "../../../fx/props/hobby/floor";
import { blend, clonePose, toWorld, type Frame, type Held } from "../../frame";
import { ANKLE } from "../../ik";
import { smooth } from "../../sequence";
import { leanBody, nudge } from "../../stance";
import { clamp01, seated, sitPhase, spotOf } from "../kit";
import { glide, lookTo, near, reachTo, seg, stand, step } from "../private/util";
import { show } from "../salon/common";
import type { Ctx, FxState, Info, Kit, Live, MoveDef, Phase, Spot } from "../types";

type Pt = { x: number; y: number };

const lerp = (a: number, b: number, k: number) => a + (b - a) * k;

function lerp3(a: Vec3, b: Vec3, k: number): Vec3 {
  return [lerp(a[0], b[0], k), lerp(a[1], b[1], k), lerp(a[2], b[2], k)];
}

function lifted(f: Frame, a: Frame, b: Frame, q: number, windows: Record<"L" | "R", [number, number]>, height: number): Frame {
  for (const side of ["L", "R"] as const) {
    const fa = a.feet[side];
    const fb = b.feet[side];
    const ft = f.feet[side];
    if (!fa || !fb || !ft) continue;
    const far = Math.hypot(fb.p[0] - fa.p[0], fb.p[1] - fa.p[1], fb.p[2] - fa.p[2]);
    if (far < 0.04) continue;
    const [w0, w1] = windows[side];
    const u = clamp01((q - w0) / (w1 - w0));
    const s = smooth(u);
    const p = lerp3(fa.p, fb.p, s);
    f.feet[side] = { ...ft, p: [p[0], p[1] + height * Math.sin(Math.PI * u), p[2]], yaw: lerp(fa.yaw ?? 0, fb.yaw ?? 0, s), knee: ft.knee };
  }
  return f;
}

export const JUGGLE = {
  beat: 0.3,
  flight: 2.7,
  throws: 24,
  rest: 1.6,
  enter: 3.4,
  exit: 2.8,
  inner: 0.15,
  outer: 0.27,
  hand: 1.1,
  dip: 0.05,
  ahead: 0.42,
  ballUp: 0.03,
  reach: 0.15,
  lean: 0.65,
  marks: { step: 0.22, pick: 0.42, back: 0.78 },
  fade: 0.12,
  leave: { carry: 0.3, drop: 0.55, back: 0.8 },
  cut: 0.6,
};

const G = 9.81;

type Ev = { t: number; kind: "throw" | "catch" };

const CYCLE = JUGGLE.throws - 1 + JUGGLE.flight + JUGGLE.rest;

function events(): { hands: Record<"L" | "R", Ev[]>; flights: { ball: number; from: "L" | "R"; at: number }[] } {
  const J = JUGGLE;
  const queues: Record<"L" | "R", number[]> = { R: [0, 2], L: [1] };
  const landing: { at: number; ball: number; hand: "L" | "R" }[] = [];
  const hands: Record<"L" | "R", Ev[]> = { L: [], R: [] };
  const flights: { ball: number; from: "L" | "R"; at: number }[] = [];
  for (let k = 0; k < J.throws; k++) {
    const hand: "L" | "R" = k % 2 === 0 ? "R" : "L";
    for (let i = landing.length - 1; i >= 0; i--)
      if (landing[i].at <= k) {
        queues[landing[i].hand].push(landing[i].ball);
        landing.splice(i, 1);
      }
    landing.sort((x, y) => x.at - y.at);
    const ball = queues[hand].shift()!;
    flights.push({ ball, from: hand, at: k });
    hands[hand].push({ t: k, kind: "throw" });
    const to = hand === "R" ? "L" : "R";
    hands[to].push({ t: k + J.flight, kind: "catch" });
    landing.push({ at: k + J.flight, ball, hand: to });
  }
  for (const h of ["L", "R"] as const) hands[h].sort((x, y) => x.t - y.t);
  return { hands, flights };
}

const EV = events();
export const JUGGLE_LOOP = CYCLE * JUGGLE.beat;

function jugFrame(s: Spot): Pt & { heading: number } {
  return { x: s.pose.x, y: s.pose.y, heading: s.poseLook };
}

function catchPoint(f: Pick<Frame, "x" | "y" | "heading">, side: "L" | "R", out: number, up: number): Vec3 {
  const J = JUGGLE;
  return toWorld(f, [side === "L" ? out : -out, J.hand + up, J.ahead]);
}

function restPoint(f: Pick<Frame, "x" | "y" | "heading">, side: "L" | "R", k = 0.5): Vec3 {
  const J = JUGGLE;
  const x = side === "L" ? J.inner + 0.06 : -(J.inner + 0.06 + (k - 0.5) * 0.04);
  return toWorld(f, [x, J.hand - 0.03, J.ahead - 0.02]);
}

function wrapBeat(b: number): number {
  return ((b % CYCLE) + CYCLE) % CYCLE;
}

function bracket(list: Ev[], beat: number): [Ev, Ev] {
  for (let i = 0; i < list.length; i++) {
    if (list[i].t > beat) {
      const prev = i > 0 ? list[i - 1] : { ...list[list.length - 1], t: list[list.length - 1].t - CYCLE };
      return [prev, list[i]];
    }
  }
  return [list[list.length - 1], { ...list[0], t: list[0].t + CYCLE }];
}

function via(a: Vec3, m: Vec3, b: Vec3, q: number): Vec3 {
  const s = smooth(clamp01(q));
  return s < 0.5 ? lerp3(a, m, s * 2) : lerp3(m, b, (s - 0.5) * 2);
}

export function handPath(f: Pick<Frame, "x" | "y" | "heading">, side: "L" | "R", time: number): Vec3 {
  const J = JUGGLE;
  const beat = wrapBeat(time / J.beat);
  const [e0, e1] = bracket(EV.hands[side], beat);
  const gap = e1.t - e0.t;
  const q = (beat - e0.t) / gap;
  const out = catchPoint(f, side, J.outer, 0.02);
  const inn = catchPoint(f, side, J.inner, 0);
  const rest = restPoint(f, side);
  const dip = (a: Vec3, b: Vec3): Vec3 => [(a[0] + b[0]) / 2, Math.min(a[1], b[1]) - J.dip, (a[2] + b[2]) / 2];
  const up: Vec3 = [(inn[0] + out[0]) / 2, out[1] + 0.07, (inn[2] + out[2]) / 2];
  const from = e0.kind === "throw" ? inn : out;
  const to = e1.kind === "throw" ? inn : out;
  if (e0.kind === "throw" && e1.kind === "catch") return via(inn, up, out, q);
  if (gap <= 1) return via(from, dip(from, to), to, q);
  const lead = 0.5 / gap;
  const tail = 0.7 / gap;
  if (q < lead) return via(from, dip(from, rest), rest, q / lead);
  if (q > 1 - tail) return via(rest, dip(rest, to), to, (q - (1 - tail)) / tail);
  return rest;
}

export function ballAt(f: Pick<Frame, "x" | "y" | "heading">, ball: number, time: number): Vec3 {
  const J = JUGGLE;
  const beat = wrapBeat(time / J.beat);
  const mine = EV.flights.filter((x) => x.ball === ball);
  for (const fl of mine) {
    for (const base of [0, -CYCLE]) {
      const k = fl.at + base;
      if (beat >= k && beat < k + J.flight) {
        const to = fl.from === "R" ? "L" : "R";
        const a = handPath(f, fl.from, k * J.beat);
        const c = handPath(f, to, (k + J.flight) * J.beat);
        const T = J.flight * J.beat;
        const tt = (beat - k) * J.beat;
        const u = tt / T;
        const vy = (c[1] - a[1] + 0.5 * G * T * T) / T;
        return [lerp(a[0], c[0], u), a[1] + vy * tt - 0.5 * G * tt * tt + J.ballUp, lerp(a[2], c[2], u)];
      }
    }
  }
  let holder: "L" | "R" = mine[mine.length - 1].from === "R" ? "L" : "R";
  for (const fl of mine) if (beat >= fl.at + J.flight) holder = fl.from === "R" ? "L" : "R";
  const p = handPath(f, holder, time);
  const lastCatch = mine[mine.length - 1].at + J.flight;
  const pair = ball === 2 && holder === "R" && (beat >= lastCatch || beat < 0.6) ? (beat >= lastCatch ? 1 : 1 - smooth(beat / 0.6)) : 0;
  const right = toWorld(f, [-1, 0, 0]);
  const dx = right[0] - f.x;
  const dz = right[2] - f.y;
  return [p[0] + dx * 0.04 * pair, p[1] + J.ballUp + 0.012 * pair, p[2] + dz * 0.04 * pair];
}

function ballsHeld(f: Pick<Frame, "x" | "y" | "heading">, time: number, opacity = 1): Held[] {
  return [0, 1, 2].map((k) => ({ kind: "juggle_ball", hand: null, at: ballAt(f, k, time), opacity, tint: JUGGLE_BALL.colours[k] }));
}

function juggleArms(f: Frame, time: number): Frame {
  for (const side of ["L", "R"] as const) reachTo(f, side, handPath(f, side, time), 1, { elbow: [side === "L" ? 1.3 : -1.3, -0.6, 0] });
  return f;
}

function juggling(ctx: Ctx, t: number): Frame {
  const s = spotOf(ctx);
  const p = jugFrame(s);
  const f = stand(p, p.heading, t);
  juggleArms(f, t);
  const runEnd = (JUGGLE.throws - 1 + JUGGLE.flight) * JUGGLE.beat;
  const apex = toWorld(f, [0, 1.5, JUGGLE.ahead + 0.05]);
  const rest = toWorld(f, [0, JUGGLE.hand, JUGGLE.ahead]);
  const k = smooth(clamp01(t / 0.6)) * smooth(clamp01((runEnd - t) / 0.6));
  lookTo(f, lerp3(rest, apex, k), 1);
  f.held = ballsHeld(f, t);
  nudge(f.body, "chest", 0.012 * Math.sin((t / JUGGLE.beat) * Math.PI));
  return f;
}

function bowl(s: Spot): Vec3 {
  return s.model(PEDESTAL.bowl[0], PEDESTAL.bowl[1] + 0.04, PEDESTAL.bowl[2]);
}

function cluster(f: Pick<Frame, "x" | "y" | "heading">, at: Vec3, opacity: number): Held[] {
  const r = toWorld(f, [-1, 0, 0]);
  const dx = r[0] - f.x;
  const dz = r[2] - f.y;
  return [0, 1, 2].map((k) => ({ kind: "juggle_ball", hand: null, at: [at[0] + dx * (k - 1) * 0.04, at[1] + JUGGLE.ballUp + (k === 1 ? 0.03 : 0), at[2] + dz * (k - 1) * 0.04] as Vec3, opacity, tint: JUGGLE_BALL.colours[k] }));
}

function picking(ctx: Ctx, t: number, k: number, holding: boolean, opacity = 1): Frame {
  const s = spotOf(ctx);
  const near = toward(s, JUGGLE.reach);
  const f = stand(near, s.look, t);
  const b = bowl(s);
  const w = Math.sin(Math.PI * clamp01(k));
  f.body = leanBody(f.body, JUGGLE.lean * smooth(w));
  const rest = restPoint(f, "R", 0.5);
  const target = lerp3(rest, [b[0], b[1] + 0.05, b[2]], smooth(w));
  reachTo(f, "R", target, 1, { elbow: [-0.6, -1, -0.3] });
  reachTo(f, "L", restPoint(f, "L"), 1, { elbow: [0.6, -1, -0.3] });
  lookTo(f, b, 1);
  if (holding && opacity > 0.001) f.held = cluster(f, target, opacity);
  return f;
}

function toward(s: Spot, d: number): Pt {
  const dx = s.lookAt.x - s.stand.x;
  const dy = s.lookAt.y - s.stand.y;
  const n = Math.hypot(dx, dy) || 1;
  return { x: s.stand.x + (dx / n) * d, y: s.stand.y + (dy / n) * d };
}

function ready(ctx: Ctx, t: number): Frame {
  const s = spotOf(ctx);
  const p = jugFrame(s);
  const f = stand(p, p.heading, t);
  juggleArms(f, 0);
  lookTo(f, toWorld(f, [0, JUGGLE.hand, JUGGLE.ahead]), 1);
  f.held = ballsHeld(f, 0);
  return f;
}

function jugglingFrame(ctx: Ctx, phase: Phase, t: number, info: Info): Frame {
  const s = spotOf(ctx);
  const J = JUGGLE;
  if (phase === "loop") return juggling(ctx, t);
  if (phase === "enter") {
    const q = seg(t / J.enter, [0, J.marks.step, J.marks.pick, J.marks.back, 1]);
    const at = toward(s, J.reach);
    if (q.i === 0) return step(stand(s.stand, s.look, t), picking(ctx, t, 0, false), q.k);
    if (q.i === 1) return picking(ctx, t, q.k * 0.5, false);
    if (q.i === 2) {
      return picking(ctx, t, 0.5 + q.k * 0.5, true, smooth(clamp01((t - J.marks.pick * J.enter) / J.fade)));
    }
    const from = picking(ctx, t, 1, true);
    const to = ready(ctx, t);
    const f = glide(blend(from, to, smooth(q.k)), { x: at.x, y: at.y, heading: s.look }, { x: s.pose.x, y: s.pose.y, heading: s.poseLook }, q.k);
    f.held = q.k < 0.5 ? from.held : to.held;
    return f;
  }
  const at = toward(s, J.reach);
  const k = clamp01(t / J.exit);
  if (info.cut) {
    const from = info.from ?? ready(ctx, t);
    const end = stand(s.stand, s.look, t);
    const f = blend(from, end, smooth(k));
    const p = smooth(clamp01(k / J.cut));
    f.held = (from.held ?? []).map((h) => ({ ...h, opacity: h.opacity * (1 - p) }));
    return f;
  }
  const L = J.leave;
  if (k < L.carry) {
    const f = glide(blend(ready(ctx, t), picking(ctx, t, 1, true), smooth(k / L.carry)), { x: s.pose.x, y: s.pose.y, heading: s.poseLook }, { x: at.x, y: at.y, heading: s.look }, k / L.carry);
    f.held = k / L.carry < 0.5 ? ready(ctx, t).held : picking(ctx, t, 1, true).held;
    return f;
  }
  if (k < L.drop) {
    const q = (k - L.carry) / (L.drop - L.carry);
    const drop = (L.carry + (L.drop - L.carry) * 0.5) * J.exit;
    return picking(ctx, t, 1 - q * 0.5, q < 0.5, smooth(clamp01((drop - t) / J.fade)));
  }
  if (k < L.back) return picking(ctx, t, 0.5 - ((k - L.drop) / (L.back - L.drop)) * 0.5, false);
  return step(picking(ctx, t, 0, false), stand(s.stand, s.look, t), (k - L.back) / (1 - L.back));
}

export const juggling_: MoveDef = {
  id: "juggling",
  group: "idle_time",
  item: "juggling_spot",
  held: "juggle_ball",
  enter: JUGGLE.enter,
  loop: JUGGLE_LOOP,
  exit: JUGGLE.exit,
  facing: "pose",
  exitBlend: 0.02,
  allow: [{ body: /^hand\.R$/, part: /^(pedestal\.bowl|juggling\.ball\.\d)$/ }],
  frame: jugglingFrame,
};

export function ballsOut(phase: Phase | "idle", t: number, stopped: { phase: Phase; t: number } | null, cut: boolean): boolean {
  const J = JUGGLE;
  if (phase === "idle") return false;
  if (phase === "loop") return true;
  if (phase === "enter") return t / J.enter >= J.marks.pick;
  if (cut) return !(stopped && stopped.phase === "enter" && stopped.t / J.enter < J.marks.pick);
  return t / J.exit < J.leave.carry + (J.leave.drop - J.leave.carry) * 0.5;
}

function jugglingFx(live: Live) {
  const balls = live.part("juggling.balls");
  return (st: FxState) => {
    if (!balls) return;
    const on = st.move === "juggling" && st.phase !== "idle";
    const out = on && ballsOut(st.phase as Phase, st.t, st.stopped, st.cut);
    if (on && out && st.phase === "exit" && st.cut) {
      const back = smooth(clamp01(st.k / JUGGLE.cut));
      show(balls, back > 0.01, back);
      return;
    }
    show(balls, !out, 1);
  };
}

export const YOGA_DOWN: [number, number][] = [[5, 35.5]];

export const YOGA = {
  enter: 3.0,
  exit: 3.4,
  walk: 0.62,
  leave: { pose: 0.45, relax: 0.62 },
  lift: 0.07,
  breath: 5,
  lunge: { hips: [0, -0.34, -0.06], spine: -0.04, chest: -0.04, front: [0.11, 0.46], back: [0.11, -0.62], toe: 0.7, hands: [0.21, 0.15, 1.56] },
  keys: [
    [0, "mountain"],
    [3.5, "mountain"],
    [6, "arms"],
    [10, "arms"],
    [11.8, "dive"],
    [14, "fold"],
    [17, "fold"],
    [20.5, "lunge"],
    [26.5, "lunge"],
    [30, "fold"],
    [32, "fold"],
    [35, "mountain"],
    [36.5, "mountain"],
    [38.3, "open"],
    [40.5, "warrior"],
    [46.5, "warrior"],
    [48.3, "open"],
    [50, "mountain"],
    [51.5, "mountain"],
    [54, "tree"],
    [60, "tree"],
    [63, "mountain"],
    [65.5, "mountain"],
  ] as [number, string][],
};

const YOGA_LOOP = YOGA.keys[YOGA.keys.length - 1][0];

function onMat(s: Spot, t: number): Frame {
  const f = stand(s.pose, s.poseLook, t, HOBBY_DIMS.yoga.mat + 0.001);
  return f;
}

function breathe(f: Frame, t: number, k = 1): Frame {
  const b = Math.sin((t / YOGA.breath) * Math.PI * 2);
  nudge(f.body, "chest", -0.018 * b * k);
  nudge(f.body, "neck", 0.01 * b * k);
  return f;
}

function mat(f: Frame, y: number): number {
  return y + (f.rootY ?? 0);
}

const POSES: Record<string, (s: Spot, t: number) => Frame> = {
  mountain: (s, t) => {
    const f = onMat(s, t);
    reachTo(f, "L", near(f, -0.035, 0.35, mat(f, 1.22)), 1, { elbow: [1, -0.6, -0.2], twist: -0.4 });
    reachTo(f, "R", near(f, 0.035, 0.35, mat(f, 1.22)), 1, { elbow: [-1, -0.6, -0.2], twist: 0.4 });
    lookTo(f, near(f, 0, 3, mat(f, 1.5)), 0.6);
    return breathe(f, t);
  },
  arms: (s, t) => {
    const f = onMat(s, t);
    nudge(f.body, "spine", -0.06);
    nudge(f.body, "chest", -0.06);
    nudge(f.body, "neck", -0.12);
    reachTo(f, "L", near(f, -0.21, 0.17, mat(f, 1.9)), 1, { elbow: [1, 0.2, 0], twist: -0.3 });
    reachTo(f, "R", near(f, 0.21, 0.17, mat(f, 1.9)), 1, { elbow: [-1, 0.2, 0], twist: 0.3 });
    return breathe(f, t);
  },
  dive: (s, t) => {
    const f = onMat(s, t);
    const p = clonePose(f.body);
    p.hips = [0, -0.01, -0.05];
    nudge(p, "hips", 0.55);
    nudge(p, "spine", 0.1);
    f.body = p;
    reachTo(f, "L", near(f, -0.25, 0.62, mat(f, 1.18)), 1, { elbow: [1, -0.3, 0], twist: 0 });
    reachTo(f, "R", near(f, 0.25, 0.62, mat(f, 1.18)), 1, { elbow: [-1, -0.3, 0], twist: 0 });
    return breathe(f, t, 0.5);
  },
  fold: (s, t) => {
    const f = onMat(s, t);
    const p = clonePose(f.body);
    p.hips = [0, -0.03, -0.18];
    nudge(p, "hips", 0.92);
    nudge(p, "spine", 0.36);
    nudge(p, "chest", 0.2);
    nudge(p, "neck", 0.18);
    f.body = p;
    for (const side of ["L", "R"] as const) {
      const ft = f.feet[side];
      if (ft) f.feet[side] = { ...ft, knee: [side === "L" ? 0.1 : -0.1, 0, 1] };
    }
    reachTo(f, "L", near(f, -0.2, 0.36, mat(f, 0.5)), 1, { elbow: [0.4, 0, 1], twist: 0 });
    reachTo(f, "R", near(f, 0.2, 0.36, mat(f, 0.5)), 1, { elbow: [-0.4, 0, 1], twist: 0 });
    return breathe(f, t, 0.5);
  },
  lunge: (s, t) => {
    const f = onMat(s, t);
    const L = YOGA.lunge;
    const p = clonePose(f.body);
    p.hips = [...L.hips] as Vec3;
    nudge(p, "spine", L.spine);
    nudge(p, "chest", L.chest);
    nudge(p, "neck", -0.08);
    f.body = p;
    f.feet = {
      L: { p: [L.front[0], ANKLE, L.front[1]], knee: [0.12, 0, 1] },
      R: { p: [-L.back[0], ANKLE, L.back[1]], knee: [-0.05, 0, 1], toe: L.toe },
    };
    reachTo(f, "L", near(f, -L.hands[0], L.hands[1], mat(f, L.hands[2])), 1, { elbow: [1, 0.2, 0], twist: -0.3 });
    reachTo(f, "R", near(f, L.hands[0], L.hands[1], mat(f, L.hands[2])), 1, { elbow: [-1, 0.2, 0], twist: 0.3 });
    lookTo(f, near(f, 0, 3, mat(f, 1.6)), 0.8);
    return breathe(f, t, 0.6);
  },
  open: (s, t) => {
    const f = onMat(s, t);
    reachTo(f, "L", near(f, -0.62, 0.12, mat(f, 1.28)), 1, { elbow: [1, -0.4, 0], twist: 0 });
    reachTo(f, "R", near(f, 0.62, 0.12, mat(f, 1.28)), 1, { elbow: [-1, -0.4, 0], twist: 0 });
    lookTo(f, near(f, 0, 3, mat(f, 1.5)), 0.6);
    return breathe(f, t);
  },
  warrior: (s, t) => {
    const f = onMat(s, t);
    const p = clonePose(f.body);
    p.hips = [0, -0.17, 0];
    nudge(p, "spine", 0, -0.5);
    nudge(p, "chest", 0, -0.4);
    f.body = p;
    f.feet = {
      L: { p: [0.16, ANKLE, 0.5], knee: [0.15, 0, 1], yaw: 0 },
      R: { p: [-0.16, ANKLE, -0.52], knee: [-1, 0, 0.2], yaw: -1.3 },
    };
    reachTo(f, "L", near(f, -0.02, 0.68, mat(f, 1.24)), 1, { elbow: [1, -0.4, 0], twist: 0 });
    reachTo(f, "R", near(f, 0.02, -0.68, mat(f, 1.24)), 1, { elbow: [-1, -0.4, 0], twist: 0 });
    lookTo(f, near(f, 0, 2.5, mat(f, 1.35)), 1);
    return breathe(f, t, 0.6);
  },
  tree: (s, t) => {
    const f = onMat(s, t);
    const p = clonePose(f.body);
    p.hips = [0.035, 0, 0];
    f.body = p;
    f.feet = {
      L: { p: [0.05, ANKLE, 0], knee: [0.05, 0, 1] },
      R: { p: [0.04, 0.3, 0.07], knee: [-1, 0, 0.3], yaw: 1.2, toe: 0.4 },
    };
    reachTo(f, "L", near(f, -0.035, 0.35, mat(f, 1.24)), 1, { elbow: [1, -0.6, -0.2], twist: -0.4 });
    reachTo(f, "R", near(f, 0.035, 0.35, mat(f, 1.24)), 1, { elbow: [-1, -0.6, -0.2], twist: 0.4 });
    lookTo(f, near(f, 0, 3, mat(f, 1.5)), 1);
    return breathe(f, t, 0.6);
  },
};

const STEP_WINDOWS: Record<"L" | "R", [number, number]> = { R: [0.02, 0.42], L: [0.22, 0.62] };

export function yogaAt(s: Spot, t: number): Frame {
  const K = YOGA.keys;
  const tt = ((t % YOGA_LOOP) + YOGA_LOOP) % YOGA_LOOP;
  for (let i = 1; i < K.length; i++) {
    if (tt <= K[i][0]) {
      const [t0, a] = K[i - 1];
      const [t1, b] = K[i];
      const q = t1 > t0 ? (tt - t0) / (t1 - t0) : 1;
      const fa = POSES[a](s, t);
      if (a === b) return fa;
      const fb = POSES[b](s, t);
      return lifted(blend(fa, fb, smooth(q)), fa, fb, q, STEP_WINDOWS, YOGA.lift);
    }
  }
  return POSES.mountain(s, t);
}

function yogaFrame(ctx: Ctx, phase: Phase, t: number, info: Info): Frame {
  const s = spotOf(ctx);
  const Y = YOGA;
  const off = stand(s.stand, s.look, t);
  const plain = onMat(s, t);
  if (phase === "loop") return yogaAt(s, t);
  if (phase === "enter") {
    const k = clamp01(t / Y.enter);
    if (k < Y.walk) return step(off, plain, k / Y.walk);
    return blend(plain, POSES.mountain(s, t), smooth((k - Y.walk) / (1 - Y.walk)));
  }
  const k = clamp01(t / Y.exit);
  const st = info.stopped;
  if (st && st.phase === "enter" && st.t / Y.enter < Y.walk) {
    const from = info.from ?? off;
    return step(from, off, k);
  }
  const from = st && st.phase === "loop" ? yogaAt(s, st.t) : POSES.mountain(s, t);
  const mid = POSES.mountain(s, t);
  const L = Y.leave;
  if (info.cut) {
    const base = info.from ?? from;
    return lifted(blend(base, off, smooth(k)), base, off, k, STEP_WINDOWS, Y.lift);
  }
  if (k < L.pose) {
    const q = k / L.pose;
    return lifted(blend(from, mid, smooth(q)), from, mid, q, STEP_WINDOWS, Y.lift);
  }
  if (k < L.relax) return blend(mid, plain, smooth((k - L.pose) / (L.relax - L.pose)));
  return step(plain, off, (k - L.relax) / (1 - L.relax));
}

export const yoga: MoveDef = {
  id: "yoga",
  group: "idle_time",
  item: "yoga_mat",
  held: null,
  enter: YOGA.enter,
  loop: YOGA_LOOP,
  exit: YOGA.exit,
  facing: "pose",
  exitBlend: 0.02,
  allow: [{ body: /^(hand|foot|shin)\.[LR]$/, part: /^mat\.(top|line)$/ }],
  frame: yogaFrame,
};

export const MEDITATE = {
  enter: 4.2,
  exit: 3.4,
  breath: 6,
  marks: { sit: 0.62 },
  leave: { uncross: 0.35 },
  lidsAt: [0.75, 1] as [number, number],
};

function seatOf(s: Spot) {
  const C = HOBBY_DIMS.cushion;
  return { x: s.pose.x, y: s.pose.y, heading: s.poseLook, height: C.base + C.h + 0.012, feet: 0.36 };
}

function crossed(s: Spot, t: number): Frame {
  const seat = seatOf(s);
  const f = seated(seat, t);
  const floor = HOBBY_DIMS.cushion.base;
  f.feet = {
    L: { p: [0.05, ANKLE + floor, 0.3], knee: [1, 0.15, 0.5], yaw: -1.2 },
    R: { p: [-0.05, ANKLE + floor, 0.45], knee: [-1, 0.15, 0.5], yaw: 1.2 },
  };
  const b = Math.sin((t / MEDITATE.breath) * Math.PI * 2);
  nudge(f.body, "chest", -0.03 * b);
  nudge(f.body, "spine", -0.02);
  nudge(f.body, "neck", 0.015 * b);
  const lift = 0.006 * b;
  reachTo(f, "L", near(f, -0.26, 0.3, 0.33 + lift), 1, { elbow: [0.8, -0.6, -0.3], twist: -1.2 });
  reachTo(f, "R", near(f, 0.26, 0.3, 0.33 + lift), 1, { elbow: [-0.8, -0.6, -0.3], twist: 1.2 });
  lookTo(f, near(f, 0, 1.6, 0.55), 0.5);
  return f;
}

function meditationFrame(ctx: Ctx, phase: Phase, t: number, info: Info): Frame {
  const s = spotOf(ctx);
  const M = MEDITATE;
  const seat = seatOf(s);
  const front = stand(s.stand, s.poseLook, t);
  if (phase === "loop") {
    const f = crossed(s, t);
    f.lids = 1;
    return f;
  }
  if (phase === "enter") {
    const k = clamp01(t / M.enter);
    if (k < M.marks.sit) return sitPhase(blend(stand(s.stand, s.look, t), front, smooth(clamp01(k / 0.15))), seat, k / M.marks.sit, t);
    const q = (k - M.marks.sit) / (1 - M.marks.sit);
    const f = blend(seated(seat, t), crossed(s, t), smooth(q));
    f.lids = smooth(clamp01((q - M.lidsAt[0]) / (M.lidsAt[1] - M.lidsAt[0]))) * 0.999;
    return f;
  }
  const k = clamp01(t / M.exit);
  const st = info.stopped;
  if (info.cut && st && st.phase === "enter" && st.t / M.enter < M.marks.sit) {
    const at = st.t / M.enter / M.marks.sit;
    return sitPhase(front, seat, at * (1 - smooth(k)), t);
  }
  const U = M.leave.uncross;
  const sq = st && st.phase === "enter" ? clamp01((st.t / M.enter - M.marks.sit) / (1 - M.marks.sit)) : 1;
  const lids = st && st.phase === "enter" ? smooth(clamp01((sq - M.lidsAt[0]) / (M.lidsAt[1] - M.lidsAt[0]))) : 1;
  if (k < U) {
    const f = blend(seated(seat, t), crossed(s, t), smooth(sq) * (1 - smooth(k / U)));
    f.lids = lids * (1 - smooth(clamp01(k / (U * 0.5))));
    return f;
  }
  return sitPhase(front, seat, 1 - (k - U) / (1 - U), t);
}

export const meditation: MoveDef = {
  id: "meditation",
  group: "idle_time",
  item: "meditation_cushion",
  held: null,
  enter: MEDITATE.enter,
  loop: MEDITATE.breath * 4,
  exit: MEDITATE.exit,
  facing: "pose",
  exitBlend: 0.02,
  allow: [
    { body: /^(hips|thigh\.[LR])$/, part: /^cushion\.(seat|top)$/ },
    { body: /^(foot|shin)\.[LR]$/, part: /^cushion\.mat$/ },
  ],
  frame: meditationFrame,
};


export const FLOOR_KITS: Kit[] = [
  { kind: "juggling_spot", face: 1, moves: [juggling_], fx: jugglingFx },
  { kind: "yoga_mat", moves: [yoga] },
  { kind: "meditation_cushion", face: 1, moves: [meditation] },
];
