import { cycleSeconds } from "../animations";
import type { Vec3 } from "../../character/pose";
import { idlePose } from "../../character/pose";
import { blend, type Frame } from "../frame";
import { ANKLE } from "../ik";
import { headingOf } from "../path";
import { angleLerp, body, bump, CAMERA_HEADING, mark, ramp, standing, vec, WALK, walkTrack, wave } from "./kit";
import { nudge } from "../stance";
import { phaseMap, type Track } from "../gait";
import { smooth } from "../sequence";
import type { Ctx, Kit, MoveDef, Phase } from "./types";

export const GENERAL = {
  stretch: { enter: 0.8, loop: 3.2, exit: 1.0 },
  think: { enter: 0.6, loop: 3.6, exit: 0.6 },
  talk: { enter: 0.6, loop: 2.8, exit: 0.6 },
  queue: { enter: 0.4, loop: 2.4, exit: 0.4 },
  approval: { enter: 0.8, loop: 2.6, exit: 0.8 },
  error: { enter: 0.8, loop: 1.6, exit: 0.9 },
  denied: { enter: 0.2, loop: 1.4, exit: 0.4 },
  stopped: { enter: 0.5, loop: 2.0, exit: 0.4 },
  idleExit: 0.3,
  stepBack: 0.32,
  turnShuffle: 0.5,
  walkRadius: 1.15,
  walkEnter: 0.6,
  walkStop: 0.6,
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
  exitBlend: 0.05,
  placed: "origin",
  facing: "free",
  frame(ctx, phase, t, info) {
    if (phase === "exit") {
      const st = info.stopped;
      const d0 = st ? walkDistance(st.phase, st.t, info.cycle) : 0;
      const v = st && st.phase === "enter" ? (WALK * st.t) / GENERAL.walkEnter : WALK;
      const T = GENERAL.walkStop;
      const length = d0 + (v * T) / 2;
      const q = Math.min(t, T);
      const d = d0 + v * q - (v * q * q) / (2 * T);
      if (d0 <= 0) return origin(ctx, t);
      return walkTrack(circleTrack(ctx, length), d, t, phaseMap(length, d0));
    }
    return walkTrack(circleTrack(ctx), walkDistance(phase, t, info.cycle), t);
  },
};

const stretch: MoveDef = {
  id: "stretch",
  group: "general",
  item: null,
  held: null,
  ...GENERAL.stretch,
  placed: "origin",
  facing: "free",
  frame(ctx, phase, t) {
    return phased(ctx, phase, t, GENERAL.stretch, ctx.origin.heading, (lt) => {
      const f = origin(ctx, lt);
      const up = bump(lt, 0.0, GENERAL.stretch.loop, 1.4);
      const sway = Math.sin((lt / GENERAL.stretch.loop) * Math.PI * 2) * up;
      nudge(f.body, "spine", -0.12 * up, 0, 0.08 * sway);
      nudge(f.body, "chest", -0.1 * up, 0, 0.06 * sway);
      nudge(f.body, "head", -0.22 * up);
      f.body.hips = [f.body.hips[0], f.body.hips[1] + 0.03 * up, f.body.hips[2]];
      for (const ft of Object.values(f.feet)) if (ft) ft.toe = 0.25 * up;
      for (const ft of Object.values(f.feet)) if (ft) ft.p = [ft.p[0], ft.p[1] + 0.03 * up, ft.p[2] - 0.02 * up];
      const lift = 0.42 * Math.sin(Math.PI * up);
      f.hands.L = { p: body(f, [0.2 - 0.04 * up + 0.05 * sway, 0.86 + 1.1 * up, 0.08 + lift]), w: 1, elbow: [1, -1 + up, -0.2] };
      f.hands.R = { p: body(f, [-0.2 + 0.04 * up + 0.05 * sway, 0.86 + 1.1 * up, 0.08 + lift]), w: 1, elbow: [-1, -1 + up, -0.2] };
      return f;
    });
  },
};

function chin(f: Frame, lt: number): Vec3 {
  return body(f, [-0.02, 1.565 + 0.01 * Math.sin(lt * 2), 0.13]);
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
      nudge(f.body, "head", 0.06, 0.12 * tilt, 0.08 * tilt);
      nudge(f.body, "chest", 0.02, 0.04 * tilt);
      const tap = bump(lt % 1.2, 0.0, 0.25);
      f.hands.R = { p: chin(f, lt), w: 1, elbow: [-0.3, -1, 0.2], wrist: [0.5 + 0.25 * tap, 0, 0.35] };
      f.hands.L = { p: body(f, [0.06, 1.12, 0.16]), w: 1, elbow: [1, -0.6, -0.2], wrist: [0.2, 0, -0.4] };
      f.marks = [mark("think", 1)];
      return f;
    });
  },
};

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
      const a = vec(lt, [
        [0, [0.2, 1.08, 0.22]],
        [0.5, [0.26, 1.18, 0.3]],
        [1.1, [0.16, 1.12, 0.26]],
        [1.7, [0.28, 1.2, 0.24]],
        [2.3, [0.22, 1.1, 0.28]],
        [L, [0.2, 1.08, 0.22]],
      ]);
      const b = vec(lt, [
        [0, [-0.2, 1.1, 0.24]],
        [0.4, [-0.24, 1.16, 0.26]],
        [0.9, [-0.3, 1.22, 0.3]],
        [1.5, [-0.18, 1.1, 0.22]],
        [2.2, [-0.26, 1.18, 0.3]],
        [L, [-0.2, 1.1, 0.24]],
      ]);
      f.hands.L = { p: body(f, a), w: 1, elbow: [1, -1, -0.3], wrist: [-0.3, 0, -0.5] };
      f.hands.R = { p: body(f, b), w: 1, elbow: [-1, -1, -0.3], wrist: [-0.3, 0, 0.5] };
      nudge(f.body, "head", 0.04 * wave(lt, 1.4), 0.08 * wave(lt, L), 0);
      f.look = { p: camera(ctx), w: 0.9 };
      f.marks = [mark("talk", 1)];
      return f;
    });
  },
};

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
      const beat = (lt % 0.6) / 0.6;
      const tap = bump(beat, 0, 0.45);
      const foot = f.feet.R;
      if (foot) {
        foot.toe = -0.32 * tap;
        foot.p = [foot.p[0], ANKLE + 0.02 * tap, foot.p[2] + 0.02];
      }
      f.hands.L = { p: body(f, [0.16, 0.98, -0.07]), w: 1, elbow: [1, -1, -0.5] };
      f.hands.R = { p: body(f, [-0.16, 0.98, -0.07]), w: 1, elbow: [-1, -1, -0.5] };
      if (ctx.spot) f.look = { p: [(ctx.spot.box[0] + ctx.spot.box[2]) / 2, 1.0, (ctx.spot.box[1] + ctx.spot.box[3]) / 2], w: 0.8 };
      f.marks = [mark("queue", 1, ctx.copy + 1)];
      return f;
    });
  },
};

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
      const sway = Math.sin((lt / 0.65) * Math.PI * 2);
      f.hands.R = { p: body(f, [-0.3 - 0.1 * sway, 1.78, 0.12]), w: 1, elbow: [-1, -0.3, 0.1], wrist: [0, 0, 0.25 * sway] };
      f.hands.L = { p: body(f, [0.17, 0.92, 0.05]), w: 0.4 };
      nudge(f.body, "chest", 0, 0, 0.04 * sway);
      f.look = { p: camera(ctx), w: 1 };
      f.marks = [mark("lock", 1)];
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
      const scratch = Math.sin(lt * 18);
      nudge(f.body, "head", 0.1, -0.12, -0.16);
      nudge(f.body, "neck", 0.04, -0.05, -0.06);
      f.hands.R = { p: body(f, [-0.1 + 0.015 * scratch, 1.79 + 0.01 * scratch, 0.0]), w: 1, elbow: [-1, -0.3, 0.1], wrist: [0.6, 0, 0] };
      f.hands.L = { p: body(f, [0.18, 0.95, 0.04]), w: 0.3 };
      if (ctx.spot) f.look = { p: [(ctx.spot.box[0] + ctx.spot.box[2]) / 2, 0.9, (ctx.spot.box[1] + ctx.spot.box[3]) / 2], w: 0.6 };
      return f;
    });
  },
};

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
    const back = (k: number) => ({ x: ctx.origin.x - Math.sin(h) * GENERAL.stepBack * k, y: ctx.origin.y - Math.cos(h) * GENERAL.stepBack * k });
    const shrugAt = (lt: number, step: number): Frame => {
      const p = back(step);
      const f = standing(p.x, p.y, h, lt);
      const up = bump(lt, 0.05, 0.85, 0.25);
      nudge(f.body, "chest", -0.03 * up);
      nudge(f.body, "head", 0.05 * up, 0, 0.12 * up);
      f.hands.L = { p: body(f, [0.36, 1.02 + 0.06 * up, 0.18]), w: up, elbow: [1, -1, -0.2], wrist: [-0.9, 0, -0.6] };
      f.hands.R = { p: body(f, [-0.36, 1.02 + 0.06 * up, 0.18]), w: up, elbow: [-1, -1, -0.2], wrist: [-0.9, 0, 0.6] };
      for (const side of ["upperArm.L", "upperArm.R"] as const) nudge(f.body, side, 0, 0, side.endsWith("L") ? 0.12 * up : -0.12 * up);
      const stepK = Math.max(0, Math.min(1, (lt - 0.7) / 0.6));
      const lift = Math.sin(stepK * Math.PI) * (step < 1 ? 1 : 0);
      if (f.feet.L) f.feet.L.p = [f.feet.L.p[0], f.feet.L.p[1] + 0.06 * lift, f.feet.L.p[2]];
      return f;
    };
    if (phase === "enter") return blend(origin(ctx, t), shrugAt(0, 0), smooth(t / GENERAL.denied.enter));
    if (phase === "loop") {
      if (info.cycle > 0) return shrugAt(GENERAL.denied.loop, 1);
      return shrugAt(t, ramp(t, 0.7, 1.3));
    }
    const p = back(1);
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

export const KITS: Kit[] = [{ kind: "general", moves: [idle, walk, stretch, think, talk, queue, approval, error, denied, stopped] }];
