import { cycleSeconds } from "../animations";
import type { Vec3 } from "../../character/pose";
import { idlePose } from "../../character/pose";
import { blend, type Frame } from "../frame";
import { ANKLE } from "../ik";
import { headingOf } from "../path";
import { add3, angleLerp, body, bump, CAMERA_HEADING, clamp01, held, lerp3, mark, ramp, standing, stepBetween, vec, WALK, walkTrack, wave } from "./kit";
import { nudge } from "../stance";
import { GAIT_IK, phaseMap, type Track } from "../gait";
import { smooth } from "../sequence";
import type { Ctx, Kit, MoveDef, Phase } from "./types";

export const GENERAL = {
  stretch: { enter: 0.8, loop: 3.2, exit: 1.0 },
  think: { enter: 0.6, loop: 3.6, exit: 0.6 },
  talk: { enter: 0.6, loop: 2.8, exit: 0.6 },
  queue: { enter: 0.4, loop: 2.4, exit: 0.4 },
  approval: { enter: 0.8, loop: 2.6, exit: 0.8 },
  answerWait: { enter: 0.8, loop: 2.6, exit: 0.8 },
  error: { enter: 0.8, loop: 1.6, exit: 0.9 },
  denied: { enter: 0.2, loop: 1.4, exit: 0.4 },
  stopped: { enter: 0.5, loop: 2.0, exit: 0.4 },
  engramReply: { enter: 0.6, loop: 3.4, exit: 0.6 },
  idleExit: 0.3,
  stepBack: 0.28,
  turnShuffle: 0.5,
  walkRadius: 1.15,
  walkEnter: 0.6,
  walkStop: 0.8,
  stopScale: 0.7,
  stopMin: 0.34,
  stopMax: 1.0,
};

function origin(ctx: Ctx, t: number, heading = ctx.origin.heading): Frame {
  return standing(ctx.origin.x, ctx.origin.y, heading, t);
}

function itemHeading(ctx: Ctx): number {
  if (!ctx.spot) return ctx.origin.heading;
  const c = { x: (ctx.spot.box[0] + ctx.spot.box[2]) / 2, y: (ctx.spot.box[1] + ctx.spot.box[3]) / 2 };
  return headingOf(c.x - ctx.origin.x, c.y - ctx.origin.y);
}

function turning(a: Frame, b: Frame, k: number): Frame {
  const f = blend(a, b, smooth(k));
  let gap = Math.abs(b.heading - a.heading) % (Math.PI * 2);
  if (gap > Math.PI) gap = Math.PI * 2 - gap;
  if (gap < 0.3) return f;
  const lift = Math.sin(Math.min(1, Math.max(0, k)) * Math.PI * 2);
  const side = lift > 0 ? "L" : "R";
  const foot = f.feet[side];
  if (foot) foot.p = [foot.p[0], foot.p[1] + 0.06 * Math.abs(lift) * Math.min(1, gap / GENERAL.turnShuffle), foot.p[2]];
  return f;
}

function phased(ctx: Ctx, phase: Phase, t: number, spans: { enter: number; exit: number }, heading: number, loop: (t: number) => Frame): Frame {
  if (phase === "loop") return loop(t);
  const rest = origin(ctx, t);
  const work = loop(0);
  if (phase === "enter") return turning(rest, work, spans.enter > 0 ? t / spans.enter : 1);
  const back = origin(ctx, t, heading);
  return turning(work, back, spans.exit > 0 ? t / spans.exit : 1);
}

const camera = (ctx: Ctx): Vec3 => {
  const f = Math.SQRT1_2;
  return [ctx.origin.x + f * 4, 1.6, ctx.origin.y + f * 4];
};

const idle: MoveDef = {
  id: "idle",
  group: "general",
  item: null,
  held: null,
  enter: 0,
  loop: cycleSeconds("idle"),
  exit: GENERAL.idleExit,
  placed: "origin",
  facing: "free",
  frame(ctx, phase, t) {
    return standing(ctx.origin.x, ctx.origin.y, ctx.origin.heading, phase === "loop" ? t : 0, idlePose(phase === "loop" ? t : 0));
  },
};

function circle(ctx: Ctx, d: number): { x: number; y: number; heading: number } {
  const r = GENERAL.walkRadius;
  const a = d / r;
  const h0 = ctx.origin.heading;
  const cx = ctx.origin.x - Math.cos(h0) * r;
  const cy = ctx.origin.y + Math.sin(h0) * r;
  return { x: cx + Math.cos(h0 - a) * r, y: cy - Math.sin(h0 - a) * r, heading: h0 - a };
}

function circleTrack(ctx: Ctx, length = Infinity): Track {
  return { length, at: (d: number) => circle(ctx, d) };
}

function walkDistance(phase: Phase, t: number, cycle: number): number {
  const e = GENERAL.walkEnter;
  return phase === "enter" ? (WALK * t * t) / (2 * e) : (WALK * e) / 2 + (cycle * cycleSeconds("walk") + t) * WALK;
}

const walk: MoveDef = {
  id: "walk",
  group: "general",
  item: null,
  held: null,
  enter: GENERAL.walkEnter,
  loop: cycleSeconds("walk"),
  exit: GENERAL.walkStop,
  exitBlend: 0.001,
  placed: "origin",
  facing: "free",
  frame(ctx, phase, t, info) {
    if (phase === "exit") {
      const st = info.stopped;
      const d0 = st ? walkDistance(st.phase, st.t, info.cycle) : 0;
      const v = st && st.phase === "enter" ? (WALK * st.t) / GENERAL.walkEnter : WALK;
      const T = GENERAL.walkStop;
      if (d0 <= 0) return origin(ctx, t);
      const p0 = phaseMap(Infinity).phi(d0);
      const want = (Math.ceil(2 * p0 - 1e-9) / 2 + GAIT_IK.stance - p0) * GAIT_IK.stride * GENERAL.stopScale;
      const D = Math.min(v * T * GENERAL.stopMax, Math.max(v * T * GENERAL.stopMin, want));
      const length = d0 + D;
      const q = Math.min(t, T);
      const b = (3 * D) / (T * T) - (2 * v) / T;
      const c = v / (T * T) - (2 * D) / (T * T * T);
      const d = d0 + v * q + b * q * q + c * q * q * q;
      return walkTrack(circleTrack(ctx, length), d, t, phaseMap(length, d0));
    }
    return walkTrack(circleTrack(ctx), walkDistance(phase, t, info.cycle), t);
  },
};

const STRETCH = {
  low: [0.2, 0.86, 0.03] as Vec3,
  front: [0.13, 1.42, 0.36] as Vec3,
  up: [0.17, 2.0, 0.0] as Vec3,
  side: [0.62, 1.52, 0.06] as Vec3,
  raise: [0.3, 0.75, 1.15] as const,
  lower: [2.2, 2.65, 3.0] as const,
};

function mirror(v: Vec3, sign: number): Vec3 {
  return [v[0] * sign, v[1], v[2]];
}

function stretchHand(lt: number): { p: Vec3; elbow: Vec3 } {
  const S = STRETCH;
  const p = vec(lt, [
    [S.raise[0], S.low],
    [S.raise[1], S.front],
    [S.raise[2], S.up],
    [S.lower[0], S.up],
    [S.lower[1], S.side],
    [S.lower[2], S.low],
  ]);
  const elbow = vec(lt, [
    [S.raise[0], [1, -1, -0.3]],
    [S.raise[1], [0.7, -1, -0.5]],
    [S.raise[2], [1, 0.5, -0.1]],
    [S.lower[0], [1, 0.5, -0.1]],
    [S.lower[1], [1, -0.1, -0.5]],
    [S.lower[2], [1, -1, -0.3]],
  ]);
  return { p, elbow };
}

function stretchPose(ctx: Ctx, lt: number): Frame {
  const f = origin(ctx, lt);
  const S = STRETCH;
  const up = ramp(lt, S.raise[1], S.raise[2]) * (1 - ramp(lt, S.lower[0], S.lower[1]));
  const sway = Math.sin(((lt - S.raise[2]) / (S.lower[0] - S.raise[2])) * Math.PI * 2) * up;
  nudge(f.body, "spine", -0.07 * up, 0, 0.07 * sway);
  nudge(f.body, "chest", -0.06 * up, 0, 0.06 * sway);
  nudge(f.body, "head", -0.2 * up, 0, 0.04 * sway);
  f.body.hips = [f.body.hips[0] - 0.01 * sway, f.body.hips[1] + 0.035 * up, f.body.hips[2]];
  for (const ft of Object.values(f.feet)) if (ft) {
    ft.toe = 0.3 * up;
    ft.p = [ft.p[0], ft.p[1] + 0.035 * up, ft.p[2] - 0.02 * up];
  }
  const h = stretchHand(lt);
  for (const [side, sign] of [["L", 1], ["R", -1]] as const) {
    const p = mirror(h.p, sign);
    f.hands[side] = { p: body(f, [p[0] + 0.03 * sway * up, p[1], p[2]]), w: 1, elbow: mirror(h.elbow, sign), wrist: [0.2 * up, 0, -0.5 * sign * up] };
  }
  return f;
}

function lowerSideways(f: Frame, from: Frame, k: number): Frame {
  const S = STRETCH;
  const y = Math.max(from.hands.L?.p[1] ?? 0, from.hands.R?.p[1] ?? 0);
  const lift = clamp01((y - 1.15) / 0.75);
  if (lift <= 0) return f;
  const out = lerp3(S.low, S.side, lift);
  const p = lerp3(out, S.low, ramp(k, 0.3, 0.9));
  const e: Vec3 = lerp3([1, -0.1, -0.5], [1, -1, -0.3], ramp(k, 0.3, 0.9));
  for (const [side, sign] of [["L", 1], ["R", -1]] as const) f.hands[side] = { p: body(f, mirror(p, sign)), w: 1, elbow: mirror(e, sign) };
  return f;
}

const stretch: MoveDef = {
  id: "stretch",
  group: "general",
  item: null,
  held: null,
  ...GENERAL.stretch,
  placed: "origin",
  facing: "free",
  frame(ctx, phase, t, info) {
    const f = phased(ctx, phase, t, GENERAL.stretch, ctx.origin.heading, (lt) => stretchPose(ctx, lt));
    if (phase === "exit" && info.from) return lowerSideways(f, info.from, t / GENERAL.stretch.exit);
    return f;
  },
};

function chin(f: Frame, lt: number): Vec3 {
  return body(f, [-0.015, 1.515 + 0.006 * Math.sin(lt * 2), 0.135]);
}

const think: MoveDef = {
  id: "think",
  group: "general",
  item: null,
  held: null,
  ...GENERAL.think,
  placed: "origin",
  facing: "free",
  frame(ctx, phase, t) {
    return phased(ctx, phase, t, GENERAL.think, ctx.origin.heading, (lt) => {
      const f = origin(ctx, lt);
      const tilt = wave(lt, GENERAL.think.loop);
      nudge(f.body, "head", 0.05, 0.14 * tilt, 0.1 * tilt);
      nudge(f.body, "chest", 0.02, 0.04 * tilt);
      const tap = bump(lt % 1.2, 0.0, 0.3);
      f.hands.R = { p: chin(f, lt), w: 1, elbow: [-0.15, -1, 0.25], wrist: [0.55 + 0.2 * tap, 0, 0.3], twist: 0.4 };
      f.hands.L = { p: body(f, [-0.04, 1.11, 0.17]), w: 1, elbow: [1, -0.7, -0.1], wrist: [0.1, 0, -0.6] };
      f.look = { p: body(f, [0.5 * tilt, 1.9, 2]), w: 0.5 };
      f.marks = [mark("think", 1)];
      return f;
    });
  },
};

const TALK = { beat: GENERAL.talk.loop / 2 };

function gesture(lt: number, phase: number): number {
  return bump(((lt / TALK.beat + phase) % 1 + 1) % 1, 0.08, 0.62, 0.12);
}

const talk: MoveDef = {
  id: "talk",
  group: "general",
  item: null,
  held: null,
  ...GENERAL.talk,
  placed: "origin",
  facing: "camera",
  frame(ctx, phase, t) {
    return phased(ctx, phase, t, GENERAL.talk, ctx.origin.heading, (lt) => {
      const f = standing(ctx.origin.x, ctx.origin.y, CAMERA_HEADING, lt);
      const L = GENERAL.talk.loop;
      const k = (Math.PI * 2) / L;
      const a = gesture(lt, 0);
      const b = gesture(lt, 0.5);
      const roll = Math.sin(lt * k * 2) * 0.015;
      f.hands.L = { p: body(f, [0.17 + 0.16 * a, 1.16 + 0.16 * a + roll, 0.26 - 0.04 * a]), w: 1, elbow: [0.3, -1, -0.2], twist: -1.1 * a - 0.4, wrist: [-0.35 * a, 0, -0.25 * a] };
      f.hands.R = { p: body(f, [-0.17 - 0.16 * b, 1.16 + 0.16 * b - roll, 0.26 - 0.04 * b]), w: 1, elbow: [-0.3, -1, -0.2], twist: 1.1 * b + 0.4, wrist: [-0.35 * b, 0, 0.25 * b] };
      nudge(f.body, "head", 0.05 * Math.sin(lt * k * 4), 0.06 * Math.sin(lt * k), 0.03 * Math.sin(lt * k * 2));
      nudge(f.body, "chest", 0, 0.04 * (a - b), 0);
      f.look = { p: camera(ctx), w: 0.9 };
      f.marks = [mark("talk", 1)];
      return f;
    });
  },
};

const QUEUE = { beat: 0.6 };

const queue: MoveDef = {
  id: "queue",
  group: "general",
  item: null,
  held: null,
  ...GENERAL.queue,
  placed: "origin",
  facing: "item",
  frame(ctx, phase, t) {
    const h = itemHeading(ctx);
    return phased(ctx, phase, t, GENERAL.queue, ctx.origin.heading, (lt) => {
      const f = standing(ctx.origin.x, ctx.origin.y, angleLerp(ctx.origin.heading, h, 1), lt);
      const beat = (((lt / QUEUE.beat) % 1) + 1) % 1;
      const tap = bump(beat, 0, 0.5);
      const foot = f.feet.R;
      if (foot) {
        foot.toe = -0.42 * tap;
        foot.p = [foot.p[0] - 0.02, ANKLE + 0.004 * tap, foot.p[2] + 0.06];
      }
      f.body.hips = [f.body.hips[0] + 0.012, f.body.hips[1], f.body.hips[2]];
      nudge(f.body, "head", 0.04 * tap, 0, 0);
      f.hands.L = { p: body(f, [0.035, 0.93, 0.15]), w: 1, elbow: [0.6, -1, -0.2], wrist: [0, 0, -0.3] };
      f.hands.R = { p: body(f, [-0.035, 0.915, 0.16]), w: 1, elbow: [-0.6, -1, -0.2], wrist: [0, 0, 0.3] };
      if (ctx.spot) f.look = { p: [(ctx.spot.box[0] + ctx.spot.box[2]) / 2, 1.0, (ctx.spot.box[1] + ctx.spot.box[3]) / 2], w: 0.8 };
      f.marks = [mark("queue", 1, ctx.copy + 1)];
      return f;
    });
  },
};

const APPROVAL = { wave: 0.65 };

const approval: MoveDef = {
  id: "approval",
  group: "general",
  item: null,
  held: null,
  ...GENERAL.approval,
  placed: "origin",
  facing: "camera",
  frame(ctx, phase, t) {
    return phased(ctx, phase, t, GENERAL.approval, ctx.origin.heading, (lt) => {
      const f = standing(ctx.origin.x, ctx.origin.y, CAMERA_HEADING, lt);
      const n = Math.round(GENERAL.approval.loop / APPROVAL.wave);
      const sway = Math.sin((lt / GENERAL.approval.loop) * n * Math.PI * 2);
      f.hands.R = { p: body(f, [-0.36 - 0.07 * sway, 1.8 - 0.02 * Math.abs(sway), 0.14]), w: 1, elbow: [-1, -0.7, 0.1], twist: 0.2, wrist: [0, 0, 0.4 * sway] };
      f.hands.L = { p: body(f, [0.2, 0.86, 0.03]), w: 1, elbow: [1, -1, -0.3] };
      nudge(f.body, "chest", 0, 0, 0.03 * sway);
      nudge(f.body, "head", 0, 0, -0.04);
      f.look = { p: camera(ctx), w: 1 };
      f.marks = [mark("lock", 1)];
      return f;
    });
  },
};

const answerWait: MoveDef = {
  id: "answer_wait",
  group: "general",
  item: null,
  held: null,
  ...GENERAL.answerWait,
  placed: "origin",
  facing: "camera",
  frame(ctx, phase, t) {
    return phased(ctx, phase, t, GENERAL.answerWait, ctx.origin.heading, (lt) => {
      const f = standing(ctx.origin.x, ctx.origin.y, CAMERA_HEADING, lt);
      const n = Math.round(GENERAL.answerWait.loop / APPROVAL.wave);
      const sway = Math.sin((lt / GENERAL.answerWait.loop) * n * Math.PI * 2);
      f.hands.R = { p: body(f, [-0.36 - 0.07 * sway, 1.8 - 0.02 * Math.abs(sway), 0.14]), w: 1, elbow: [-1, -0.7, 0.1], twist: 0.2, wrist: [0, 0, 0.4 * sway] };
      f.hands.L = { p: body(f, [0.2, 0.86, 0.03]), w: 1, elbow: [1, -1, -0.3] };
      nudge(f.body, "chest", 0, 0, 0.03 * sway);
      nudge(f.body, "head", 0, 0, -0.04);
      f.look = { p: camera(ctx), w: 1 };
      f.marks = [mark("question", 1)];
      return f;
    });
  },
};

const error: MoveDef = {
  id: "error",
  group: "general",
  item: null,
  held: null,
  ...GENERAL.error,
  placed: "origin",
  facing: "free",
  frame(ctx, phase, t) {
    return phased(ctx, phase, t, GENERAL.error, ctx.origin.heading, (lt) => {
      const f = origin(ctx, lt);
      const n = Math.round(GENERAL.error.loop / 0.2);
      const scratch = Math.sin((lt / GENERAL.error.loop) * n * Math.PI * 2);
      nudge(f.body, "head", 0.08, -0.14, -0.14);
      nudge(f.body, "neck", 0.03, -0.05, -0.05);
      f.hands.R = { p: body(f, [-0.09 + 0.012 * scratch, 1.77 + 0.012 * scratch, 0.02]), w: 1, elbow: [-1, 0.1, 0.3], wrist: [0.9, 0, 0.2], twist: 0.6 };
      f.hands.L = { p: body(f, [0.2, 0.86, 0.03]), w: 1, elbow: [1, -1, -0.3] };
      if (ctx.spot) f.look = { p: [(ctx.spot.box[0] + ctx.spot.box[2]) / 2, 0.9, (ctx.spot.box[1] + ctx.spot.box[3]) / 2], w: 0.6 };
      return f;
    });
  },
};

const DENIED = { up: [0.05, 0.85] as const, step: [0.75, 1.3] as const };

const denied: MoveDef = {
  id: "denied",
  group: "general",
  item: null,
  held: null,
  ...GENERAL.denied,
  placed: "origin",
  facing: "free",
  frame(ctx, phase, t, info) {
    const h = ctx.origin.heading;
    const p = { x: ctx.origin.x - Math.sin(h) * GENERAL.stepBack, y: ctx.origin.y - Math.cos(h) * GENERAL.stepBack };
    const shrugAt = (lt: number, k: number): Frame => {
      const f = stepBetween(origin(ctx, lt), standing(p.x, p.y, h, lt), k);
      const up = bump(lt, DENIED.up[0], DENIED.up[1], 0.25);
      nudge(f.body, "chest", -0.03 * up);
      nudge(f.body, "neck", 0.02 * up);
      nudge(f.body, "head", 0.06 * up, 0, 0.14 * up);
      f.body.hips = [f.body.hips[0], f.body.hips[1] + 0.01 * up, f.body.hips[2]];
      const down = (sign: number) => ({ p: body(f, [0.2 * sign, 0.86, 0.03]), w: 1, elbow: [sign, -1, -0.3] as Vec3 });
      const open = (sign: number) => ({ p: body(f, [0.46 * sign, 1.12, 0.12]), w: 1, elbow: [0.3 * sign, -1, -0.5] as Vec3, twist: -1.4 * sign, wrist: [-0.5, 0, -0.35 * sign] as Vec3 });
      for (const [side, sign] of [["L", 1], ["R", -1]] as const) {
        const a = down(sign);
        const b = open(sign);
        f.hands[side] = { p: lerp3(a.p, b.p, up), w: 1, elbow: lerp3(a.elbow, b.elbow, up), twist: b.twist * up, wrist: [b.wrist[0] * up, 0, b.wrist[2] * up] };
      }
      return f;
    };
    if (phase === "enter") return blend(origin(ctx, t), shrugAt(0, 0), smooth(t / GENERAL.denied.enter));
    if (phase === "loop") {
      if (info.cycle > 0) return shrugAt(GENERAL.denied.loop, 1);
      return shrugAt(t, ramp(t, DENIED.step[0], DENIED.step[1]));
    }
    return blend(shrugAt(GENERAL.denied.loop, 1), standing(p.x, p.y, h, t), smooth(t / GENERAL.denied.exit));
  },
};

const stopped: MoveDef = {
  id: "stopped",
  group: "general",
  item: null,
  held: null,
  ...GENERAL.stopped,
  placed: "origin",
  facing: "camera",
  frame(ctx, phase, t) {
    const pose = (lt: number, lift: number) => {
      const f = origin(ctx, lt);
      f.hands.L = { p: body(f, [0.2, 0.86 + 0.07 * lift, 0.02 + 0.08 * lift]), w: 1, elbow: [1, -1, -0.3] };
      f.hands.R = { p: body(f, [-0.2, 0.86 + 0.07 * lift, 0.02 + 0.08 * lift]), w: 1, elbow: [-1, -1, -0.3] };
      f.look = { p: camera(ctx), w: 1 };
      return f;
    };
    if (phase === "enter") {
      const k = t / GENERAL.stopped.enter;
      return blend(origin(ctx, t), pose(t, 1 - smooth(k)), smooth(Math.min(1, k * 1.6)));
    }
    return phased(ctx, phase, t, GENERAL.stopped, ctx.origin.heading, (lt) => pose(lt, 0));
  },
};

export const ENGRAM_REPLY = {
  palm: [-0.27, 1.14, 0.3] as Vec3,
  turn: -0.45,
  stone: 0.004,
  stoneScale: 0.75,
  stoneIn: [0.05, 0.55] as const,
  rise: [0.45, 1.55] as const,
  nod: [1.7, 2.55] as const,
  out: [2.6, 3.3] as const,
  height: 0.05,
  figure: 1,
  nods: 2,
};

const engramReply: MoveDef = {
  id: "engram_reply",
  group: "general",
  item: null,
  held: null,
  ...GENERAL.engramReply,
  placed: "origin",
  facing: "free",
  frame(ctx, phase, t) {
    const E = ENGRAM_REPLY;
    return phased(ctx, phase, t, GENERAL.engramReply, ctx.origin.heading, (lt) => {
      const f = standing(ctx.origin.x, ctx.origin.y, CAMERA_HEADING + E.turn, lt);
      const palm = body(f, E.palm);
      const shown = ramp(lt, E.stoneIn[0], E.stoneIn[1]) * (1 - ramp(lt, E.out[0], E.out[1]));
      const rise = ramp(lt, E.rise[0], E.rise[1]);
      const ghost = rise * (1 - ramp(lt, E.out[0] - 0.15, E.out[1] - 0.1));
      const nodding = bump(lt, E.nod[0], E.nod[1], 0.1);
      const beat = Math.sin(((lt - E.nod[0]) / (E.nod[1] - E.nod[0])) * Math.PI * E.nods);
      f.hands.R = { p: palm, w: 1, elbow: [-0.7, -1, -0.15], twist: 1.35, wrist: [-0.35, 0, 0.3] };
      f.hands.L = { p: body(f, [0.2, 0.86, 0.03]), w: 1, elbow: [1, -1, -0.3] };
      nudge(f.body, "head", 0.06 + 0.11 * nodding * Math.abs(beat), -0.14, 0);
      nudge(f.body, "neck", 0.02 + 0.03 * nodding * Math.abs(beat), -0.05, 0);
      nudge(f.body, "chest", 0.03, -0.03, 0);
      const stone = add3(palm, [0, E.stone, 0]);
      const figure = add3(stone, [0, 0.05 + E.height * rise, 0]);
      if (shown > 0.001) f.held.push(held("obsidian_stone", null, shown, { at: stone, scale: E.stoneScale }));
      if (ghost > 0.001) f.held.push(held("engram_holo", null, ghost, { at: figure, scale: E.figure * (0.4 + 0.6 * rise) }));
      f.look = { p: lerp3(stone, figure, 0.6 * rise), w: 0.55 };
      return f;
    });
  },
};

export const KITS: Kit[] = [{ kind: "general", moves: [idle, walk, stretch, think, talk, queue, approval, answerWait, error, denied, stopped, engramReply] }];
