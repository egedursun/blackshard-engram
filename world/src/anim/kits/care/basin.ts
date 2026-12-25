import * as THREE from "three";
import type { Vec3 } from "../../../character/pose";
import { fxMat } from "../../../fx/glow";
import { CARE_GRIP, CARE_PROPS } from "../../../fx/props/care";
import { COUNTER_T, GROOM, VANITY_TOP } from "../../../items/private/bath";
import type { Point } from "../../../layout";
import type { Frame } from "../../frame";
import type { Grip, Hold } from "../../face";
import { nudge } from "../../stance";
import { spotOf } from "../kit";
import type { Ctx, FxState, Info, Live, MoveDef, Phase, Spot } from "../types";
import { along, fadeHeld, lookTo, near, reachTo, seg, stand, step } from "../private/util";
import { ANCHOR, carry, headAt, held, lerp3, mid3, named, onFace, path1, raised, setOn, span, toward, window, type Aim, type Key } from "./common";

const Q = CARE_PROPS;
const TOP = VANITY_TOP + COUNTER_T;

export const BASIN = {
  close: 0.18,
  side: 0.27,
  mirror: { ahead: 1.0, up: 1.62, w: 0.7 },
  lever: [0.035, 0.22, -0.19] as Vec3,
  under: [0, 0.13, -0.05] as Vec3,
  rinse: [0, 0.17, -0.06] as Vec3,
  pump: [-0.5, 0.205, -0.14] as Vec3,
  lid: [0.3, 0, -0.035] as Vec3,
  elbowR: [-1, -0.8, -0.25] as Vec3,
  elbowL: [1, -0.8, -0.25] as Vec3,
  high: { R: [-1, -0.35, -0.45] as Vec3, L: [1, -0.35, -0.45] as Vec3 },
  cheek: { R: [-0.75, -0.85, 0.2] as Vec3, L: [0.75, -0.85, 0.2] as Vec3 },
  counter: { side: 0.2, ahead: 0.32, up: 0.012 },
  fade: 0.12,
};

export const FACE_WASH = { enter: 3.2, loop: 6, exit: 2.6, marks: [0, 0.3, 0.55, 0.8, 1], loopMarks: [0, 0.7, 1.3, 2.4, 3.0, 3.7, 4.3, 5.4, 6.0], exitMarks: [0, 0.35, 0.55, 1] };

type Geo = { s: Spot; work: Point; right: Point; left: Point; m(v: Vec3): Vec3; yaw: number };

function geoOf(ctx: Ctx): Geo {
  const s = spotOf(ctx);
  const work = along(s.pose, s.poseLook, BASIN.close);
  return {
    s,
    work,
    right: along(work, s.poseLook, 0, BASIN.side),
    left: along(work, s.poseLook, 0, -BASIN.side),
    m: (v) => s.model(v[0], TOP + v[1], v[2]),
    yaw: s.place.yaw,
  };
}

function at(g: Geo, p: Point, t: number, lean = 0): Frame {
  const f = stand(p, g.s.poseLook, t);
  if (lean) {
    nudge(f.body, "hips", 0.2 * lean);
    nudge(f.body, "spine", 0.16 * lean);
    nudge(f.body, "chest", 0.1 * lean);
    f.body.hips = [0, -0.015 * lean, -0.07 * lean];
  }
  return f;
}

function mirror(f: Frame, w = BASIN.mirror.w, up = 0, side = 0): Frame {
  return lookTo(f, near(f, side, BASIN.mirror.ahead, BASIN.mirror.up + up), w);
}

const SLACK: Record<"L" | "R", Vec3> = { L: [0.45, -1, -0.35], R: [-0.45, -1, -0.35] };

function arm(f: Frame, side: "L" | "R", p: Vec3, w = 1, wrist: Vec3 = [0, 0, 0], elbow?: Vec3): Frame {
  const e = elbow ?? (side === "R" ? BASIN.elbowR : BASIN.elbowL);
  const k = Math.min(1, Math.max(0, w));
  const d = SLACK[side];
  return reachTo(f, side, p, w, { elbow: [d[0] + (e[0] - d[0]) * k, d[1] + (e[1] - d[1]) * k, d[2] + (e[2] - d[2]) * k], wrist: [wrist[0] * k, wrist[1] * k, wrist[2] * k] });
}

function home(g: Geo, local: Vec3, rot: Vec3, grip: Vec3): Hold {
  const p0 = g.m(local);
  const quat = new THREE.Quaternion().setFromEuler(new THREE.Euler(rot[0], g.yaw + rot[1], rot[2], "YXZ"));
  const p = new THREE.Vector3(...grip).applyQuaternion(quat).add(new THREE.Vector3(...p0));
  return { at: p0, quat, grip: [p.x, p.y, p.z] };
}

const TRAY = 0.01;

const HOMES = {
  razor: (g: Geo) => home(g, [GROOM.razor.x, TRAY + Q.razor.r, GROOM.razor.z], [0, GROOM.razor.yaw, 0], CARE_GRIP.razor),
  trimmer: (g: Geo) => home(g, [GROOM.trimmer.x, TRAY + Q.trimmer.r, GROOM.trimmer.z], [0, GROOM.trimmer.yaw, 0], CARE_GRIP.trimmer),
  comb: (g: Geo) => home(g, [GROOM.comb.x, TRAY + Q.comb.t / 2, GROOM.comb.z], [0, GROOM.comb.yaw, Math.PI / 2], CARE_GRIP.comb),
  dryer: (g: Geo) => home(g, [GROOM.dryer.x, Q.dryer.r, GROOM.dryer.z], [0, GROOM.dryer.yaw, Math.PI / 2], CARE_GRIP.dryer),
  cream: (g: Geo) => home(g, [GROOM.cream.x, 0, GROOM.cream.z], [0, 0, 0], CARE_GRIP.jar),
  mask: (g: Geo) => home(g, [GROOM.mask.x, 0, GROOM.mask.z], [0, 0, 0], CARE_GRIP.jar),
};

const RAZOR_N: Vec3 = [0, Math.cos(Q.razor.tilt), -Math.sin(Q.razor.tilt)];
export const GRIPS: Record<string, Grip> = {
  razor: { tip: [0, Q.razor.neck * 0.55 + RAZOR_N[1] * Q.razor.head.h * 0.5, Q.razor.len / 2 + Q.razor.neck + RAZOR_N[2] * Q.razor.head.h * 0.5], axis: RAZOR_N, up: [0, 0, -1], grip: CARE_GRIP.razor },
  trimmer: { tip: [0, 0.002, Q.trimmer.len / 2 + Q.trimmer.head.d], axis: [0, 0, 1], up: [0, 1, 0], grip: CARE_GRIP.trimmer },
  comb: { tip: [0, -Q.comb.h * 0.055 - Q.comb.teeth, -Q.comb.len / 2 + Q.comb.handle + (Q.comb.len - Q.comb.handle) / 2], axis: [0, -1, 0], up: [0, 0, 1], grip: CARE_GRIP.comb },
  hair_dryer: { tip: [0, 0, Q.dryer.front + Q.dryer.nozzle], axis: [0, 0, 1], up: [0, 1, 0], grip: CARE_GRIP.dryer },
  jar: { tip: [0, Q.jar.h, 0], axis: [0, 1, 0], up: [0, 0, 1], grip: CARE_GRIP.jar },
};

const CARRY: Record<"L" | "R", Vec3> = { R: [0.3, 0.2, 0.2], L: [0.3, -0.2, -0.2] };

function ready(f: Frame, side: "L" | "R", g: Grip, rot: Vec3 = CARRY[side]): Hold {
  return carry(g, near(f, side === "R" ? 0.12 : -0.12, 0.3, 1.12), f.heading, rot);
}

function onCounter(f: Frame, side: "L" | "R"): Vec3 {
  const C = BASIN.counter;
  return near(f, side === "R" ? C.side : -C.side, C.ahead, TOP + C.up);
}

function cupped(g: Geo, f: Frame, k: number): { R: Vec3; L: Vec3 } {
  const w = g.m(BASIN.under);
  const r = near(f, 0.055, 0, 0);
  return {
    R: [w[0] + (r[0] - f.x), w[1] - 0.02 + 0.02 * k, w[2] + (r[2] - f.y)],
    L: [w[0] - (r[0] - f.x), w[1] - 0.02 + 0.02 * k, w[2] - (r[2] - f.y)],
  };
}

function palms(f: Frame, lift: number, rub: number): { R: Vec3; L: Vec3 } {
  return {
    R: headAt(f, [ANCHOR.cheekR[0] - 0.02, ANCHOR.cheekR[1] + lift + rub, ANCHOR.cheekR[2] + 0.015]),
    L: headAt(f, [ANCHOR.cheekL[0] + 0.02, ANCHOR.cheekL[1] + lift - rub, ANCHOR.cheekL[2] + 0.015]),
  };
}

function washing(g: Geo, t: number): Frame {
  const M = FACE_WASH.loopMarks;
  const second = t >= M[4];
  const local = second ? t - M[4] : t;
  const lean = 0.7 + 0.25 * window(local, M[1], M[3] + 0.2, 0.35);
  const f = at(g, g.work, t, lean);
  lookTo(f, g.m([0, 0.05, 0.02]), 0.6 * (1 - window(local, M[1], M[3], 0.3)));
  const c = cupped(g, f, span(local, 0, M[1]));
  const lift = window(local, M[1], M[3] + 0.3, 0.3);
  const rub = Math.sin(((local - M[2]) / (M[3] - M[2])) * Math.PI * (second ? 3 : 2)) * 0.035 * window(local, M[2], M[3], 0.15);
  const p = palms(f, second ? 0.01 : 0, rub);
  arm(f, "R", lift > 0 ? mid3(c.R, p.R, lift) : c.R, 1, [0.9 * lift, 0, -0.9 * lift], [-1, -0.6, -0.5]);
  arm(f, "L", lift > 0 ? mid3(c.L, p.L, lift) : c.L, 1, [0.9 * lift, 0, 0.9 * lift], [1, -0.6, -0.5]);
  f.eyes = 1 - lift;
  return f;
}

function faceWashFrame(ctx: Ctx, phase: Phase, t: number, info: Info): Frame {
  const g = geoOf(ctx);
  const C = FACE_WASH;
  const lever = g.m(BASIN.lever);
  if (phase === "loop") return washing(g, t);
  if (phase === "enter") {
    const q = seg(t / C.enter, C.marks);
    if (q.i === 0) return step(at(g, g.s.stand, t), mirror(at(g, g.work, t)), q.k);
    if (q.i === 1) {
      const f = mirror(at(g, g.work, t, 0.3 * q.k), BASIN.mirror.w * (1 - q.k));
      return arm(f, "R", lever, span(q.k, 0, 0.7), [0.4, 0, 0]);
    }
    if (q.i === 2) {
      const f = at(g, g.work, t, 0.3 + 0.4 * q.k);
      lookTo(f, g.m([0, 0.05, 0.02]), 0.6);
      const c = cupped(g, f, 0);
      arm(f, "R", mid3(lever, c.R, q.k, 0.05), 1, [0.4 * (1 - q.k), 0, 0]);
      return arm(f, "L", c.L, span(q.k, 0.2, 1));
    }
    return washing(g, 0);
  }
  if (info.cut) return step(at(g, g.work, t), at(g, g.s.stand, t), t / C.exit);
  const q = seg(t / C.exit, C.exitMarks);
  if (q.i === 0) {
    const f = at(g, g.work, t, 0.7 - 0.3 * q.k);
    lookTo(f, g.m([0, 0.05, 0.02]), 0.6);
    const c = cupped(g, f, 0);
    arm(f, "R", mid3(c.R, lever, q.k, 0.04), 1, [0.4 * q.k, 0, 0]);
    return arm(f, "L", c.L, 1 - span(q.k, 0.3, 1));
  }
  if (q.i === 1) {
    const f = mirror(at(g, g.work, t, 0.4 * (1 - q.k)), BASIN.mirror.w * q.k);
    const shake = Math.sin(q.k * Math.PI * 6) * 0.02 * (1 - q.k);
    arm(f, "R", near(f, 0.16, 0.26 + shake, 0.98 + shake), 1 - span(q.k, 0.5, 1));
    return arm(f, "L", near(f, -0.16, 0.26 - shake, 0.98 - shake), 1 - span(q.k, 0.5, 1));
  }
  return step(mirror(at(g, g.work, t)), at(g, g.s.stand, t), q.k);
}

export type Look = { lean: Key<number>[]; up: Key<number>[]; side: Key<number>[] };

export type Beat = { dur: number; tool(f: Frame, k: number, g: Geo): Hold; free?(f: Frame, k: number, g: Geo): { p: Vec3; w: number; wrist?: Vec3; elbow?: Vec3 } | null };

export type Tool = {
  id: string;
  prop: string;
  grip: Grip;
  side: "L" | "R";
  spot: "right" | "left";
  home(g: Geo): Hold;
  enter: number;
  exit: number;
  look: Look;
  beats: Beat[];
  first: Aim | ((f: Frame) => Hold);
  elbow?: Vec3;
  wrist?: Vec3;
  free(f: Frame, g: Geo): { p: Vec3; w: number; wrist?: Vec3; elbow?: Vec3 } | null;
  rinse?: boolean;
  prep?: { dur: number; frame(f: Frame, k: number, g: Geo, tool: Hold): void };
};

export const TOOL_MARKS = { enter: [0, 0.2, 0.34, 0.56, 1], exit: [0, 0.3, 0.55, 0.7, 1] };

export function beatSpans(beats: { dur: number }[]): [number, number][] {
  let at = 0;
  return beats.map((b) => {
    const span: [number, number] = [at, at + b.dur];
    at += b.dur;
    return span;
  });
}

function loopLength(tool: Tool): number {
  return tool.beats.reduce((a, b) => a + b.dur, 0);
}

function firstHold(tool: Tool, f: Frame): Hold {
  return typeof tool.first === "function" ? tool.first(f) : onFace(f, tool.grip, tool.first);
}

function toolBody(tool: Tool, g: Geo, t: number, lt: number): Frame {
  const L = tool.look;
  const f = at(g, g.work, t, path1(lt, L.lean));
  return mirror(f, BASIN.mirror.w, path1(lt, L.up), path1(lt, L.side));
}

function looping(tool: Tool, g: Geo, t: number): Frame {
  const f = toolBody(tool, g, t, t);
  let acc = 0;
  let beat = tool.beats[tool.beats.length - 1];
  let k = 1;
  for (const b of tool.beats) {
    if (t < acc + b.dur) {
      beat = b;
      k = (t - acc) / b.dur;
      break;
    }
    acc += b.dur;
  }
  const h = beat.tool(f, k, g);
  arm(f, tool.side, h.grip, 1, tool.wrist ?? [0.2, 0, tool.side === "R" ? 0.5 : -0.5], tool.elbow ?? BASIN.high[tool.side]);
  const other = tool.side === "R" ? "L" : "R";
  const free = beat.free?.(f, k, g) ?? tool.free(f, g);
  if (free) arm(f, other, free.p, free.w, free.wrist ?? [0, 0, 0], free.elbow);
  f.held = [held(tool.prop, tool.side, f, h)];
  return f;
}

function spotOfTool(tool: Tool, g: Geo): Point {
  return tool.spot === "right" ? g.right : g.left;
}

function toolFrame(tool: Tool): MoveDef["frame"] {
  return (ctx: Ctx, phase: Phase, t: number, info: Info): Frame => {
    const g = geoOf(ctx);
    const side = tool.side;
    const other = side === "R" ? "L" : "R";
    const H = tool.home(g);
    const spot = spotOfTool(tool, g);
    const loopEnd = loopLength(tool);
    const grab = (f: Frame) => near(f, side === "R" ? 0.15 : -0.15, 0.2, 0.95);
    if (phase === "loop") return looping(tool, g, t);
    if (phase === "enter") {
      const prep = tool.prep?.dur ?? 0;
      const E = tool.enter - prep;
      const tt = Math.min(t, E);
      const q = seg(tt / E, TOOL_MARKS.enter);
      if (t > E && tool.prep) {
        const k = (t - E) / prep;
        const f = mirror(at(g, g.work, t), BASIN.mirror.w * 0.8);
        const h = ready(f, side, tool.grip);
        arm(f, side, h.grip);
        tool.prep.frame(f, k, g, h);
        f.held = [held(tool.prop, side, f, h), ...f.held];
        return f;
      }
      if (q.i === 0) return step(at(g, g.s.stand, t), mirror(at(g, spot, t, 0.25), 0.5), q.k);
      if (q.i === 1) {
        const f = mirror(at(g, spot, t, 0.25 + 0.12 * Math.sin(Math.PI * q.k)), 0.5);
        return arm(f, side, mid3(grab(f), H.grip, q.k, 0.06), span(q.k, 0, 0.6), [0.6, 0, 0]);
      }
      if (q.i === 2) {
        const f = step(mirror(at(g, spot, t, 0.25), 0.5), mirror(at(g, g.work, t)), q.k);
        const h = toward(H, ready(f, side, tool.grip), q.k, 0.08);
        arm(f, side, h.grip, 1, [0.6 * (1 - q.k), 0, 0]);
        f.held = [held(tool.prop, side, f, h)];
        return f;
      }
      if (tool.prep) {
        const f = mirror(at(g, g.work, t));
        const h = ready(f, side, tool.grip);
        arm(f, side, h.grip);
        f.held = [held(tool.prop, side, f, h)];
        tool.prep.frame(f, 0, g, h);
        return f;
      }
      const f = toolBody(tool, g, t, 0);
      const h = toward(ready(f, side, tool.grip), firstHold(tool, f), q.k, 0.05);
      arm(f, side, h.grip, 1, [0.2, 0, (side === "R" ? 0.5 : -0.5) * q.k], tool.elbow ?? BASIN.high[side]);
      const free = tool.free(f, g);
      if (free) arm(f, other, free.p, free.w * span(q.k, 0.2, 1), free.wrist ?? [0, 0, 0], free.elbow);
      f.held = [held(tool.prop, side, f, h)];
      return f;
    }
    if (info.cut) return step(at(g, g.work, t), at(g, g.s.stand, t), t / tool.exit);
    const q = seg(t / tool.exit, TOOL_MARKS.exit);
    if (q.i === 0) {
      const f = toolBody(tool, g, t, loopEnd);
      mirror(f, BASIN.mirror.w * (1 - q.k));
      const from = firstHold(tool, f);
      const to = tool.rinse ? carry(tool.grip, g.m(BASIN.rinse), f.heading, [1.2, 0.3, 0]) : ready(f, side, tool.grip);
      const h = toward(from, to, q.k, 0.05);
      arm(f, side, h.grip);
      const free = tool.free(f, g);
      if (free) arm(f, other, free.p, free.w * (1 - span(q.k, 0.3, 1)), free.wrist ?? [0, 0, 0], free.elbow);
      if (!info.cut) f.held = [held(tool.prop, side, f, h)];
      return f;
    }
    if (q.i === 1) {
      const f = at(g, g.work, t, tool.rinse ? 0.45 * (1 - q.k) : 0);
      const from = tool.rinse ? carry(tool.grip, g.m(BASIN.rinse), f.heading, [1.2, 0.3, 0]) : ready(f, side, tool.grip);
      const h = toward(from, ready(f, side, tool.grip), q.k, 0.05);
      arm(f, side, h.grip);
      if (!info.cut) f.held = [held(tool.prop, side, f, h)];
      return f;
    }
    if (q.i === 2) {
      const f = step(at(g, g.work, t), at(g, spot, t, 0.25), q.k);
      const h = toward(ready(f, side, tool.grip), H, q.k, 0.08);
      arm(f, side, h.grip, 1, [0.6 * q.k, 0, 0]);
      if (!info.cut) f.held = [held(tool.prop, side, f, h)];
      return f;
    }
    if (q.i === 3) {
      const f = at(g, spot, t, 0.25);
      return arm(f, side, mid3(H.grip, grab(f), q.k, 0.05), 1 - span(q.k, 0.3, 1), [0.6 * (1 - q.k), 0, 0]);
    }
    return step(at(g, spot, t, 0.25), at(g, g.s.stand, t), q.k);
  };
}

function homeAway(tool: Tool, st: FxState): boolean {
  const E = tool.enter - (tool.prep?.dur ?? 0);
  const M = TOOL_MARKS;
  if (st.phase === "enter") return st.t >= E * M.enter[2] + BASIN.fade;
  if (st.phase === "exit") return !st.cut && st.t < tool.exit * M.exit[3] - BASIN.fade;
  return st.phase === "loop";
}

function stroke(from: Aim, to: Aim, g: Grip): Beat["tool"] {
  return (f, k) => toward(onFace(f, g, from), onFace(f, g, to), k);
}

function hop(from: Aim, to: Aim, out: Vec3, g: Grip): Beat["tool"] {
  return (f, k) => {
    const mid: Aim = { at: [(from.at[0] + to.at[0]) / 2 + out[0], (from.at[1] + to.at[1]) / 2 + out[1], (from.at[2] + to.at[2]) / 2 + out[2]], axis: k < 0.5 ? from.axis : to.axis, up: k < 0.5 ? from.up : to.up };
    const a = onFace(f, g, from);
    const b = onFace(f, g, to);
    const c = onFace(f, g, mid);
    return k < 0.5 ? toward(a, c, k * 2) : toward(c, b, (k - 0.5) * 2);
  };
}

function rinseBeat(from: Aim, to: Aim, g: Grip): Beat[] {
  const down = (f: Frame, geo: Geo) => carry(g, geo.m(BASIN.rinse), f.heading, [1.2, 0.3, 0]);
  return [
    { dur: 0.5, tool: (f, k, geo) => toward(onFace(f, g, from), down(f, geo), k, 0.05) },
    {
      dur: 0.6,
      tool: (f, k, geo) => {
        const r = geo.m(BASIN.rinse);
        return carry(g, [r[0] + 0.02 * Math.sin(k * Math.PI * 4), r[1] - 0.02 * Math.sin(k * Math.PI), r[2]], f.heading, [1.2, 0.3, 0]);
      },
    },
    { dur: 0.5, tool: (f, k, geo) => toward(down(f, geo), onFace(f, g, to), k, 0.05) },
  ];
}

const R_TOP: Aim = { at: [ANCHOR.cheekR[0], ANCHOR.cheekR[1] + 0.03, ANCHOR.cheekR[2] - 0.005], axis: [1, 0, 0.12], up: [0, -0.8, 0.55] };
const R_LOW: Aim = { at: [ANCHOR.jawR[0], ANCHOR.jawR[1] + 0.005, ANCHOR.jawR[2] + 0.02], axis: [1, 0.25, 0.1], up: [0, -0.65, 0.75] };
const L_TOP: Aim = { at: [ANCHOR.cheekL[0], ANCHOR.cheekL[1] + 0.03, ANCHOR.cheekL[2] - 0.005], axis: [-1, 0, 0.12], up: [0.2, -0.8, 0.55] };
const L_LOW: Aim = { at: [ANCHOR.jawL[0], ANCHOR.jawL[1] + 0.005, ANCHOR.jawL[2] + 0.02], axis: [-1, 0.25, 0.1], up: [0.2, -0.65, 0.75] };
const CHIN_LOW: Aim = { at: [0, ANCHOR.chin[1] - 0.004, ANCHOR.chin[2] - 0.06], axis: [0, 1, 0.1], up: [0, -0.2, 1] };
const CHIN_TIP: Aim = { at: [0, ANCHOR.chin[1] + 0.006, ANCHOR.chin[2] + 0.004], axis: [0, 0.6, -0.8], up: [0, -0.8, -0.2] };

const RZ = GRIPS.razor;

const SHAVE_TOOL: Tool = {
  id: "shave",
  elbow: [-0.75, -0.85, 0.2],
  prop: "razor",
  grip: RZ,
  side: "R",
  spot: "right",
  home: HOMES.razor,
  enter: 4.6,
  exit: 3.2,
  rinse: true,
  first: R_TOP,
  look: {
    lean: [[0, 0], [2.3, 0], [2.6, 0.45], [3.3, 0.45], [3.6, 0], [7, 0]],
    up: [[0, 0], [2.3, 0], [2.6, -0.2], [3.3, -0.2], [3.6, 0], [5.0, 0], [5.4, 0.28], [6.4, 0.28], [6.8, 0], [7, 0]],
    side: [[0, -0.06], [2.0, -0.06], [3.6, 0.06], [5.0, 0.06], [5.4, 0], [6.8, -0.06], [7, -0.06]],
  },
  beats: [
    { dur: 1.0, tool: stroke(R_TOP, R_LOW, RZ) },
    { dur: 0.4, tool: hop(R_LOW, R_TOP, [-0.03, 0, 0.01], RZ) },
    { dur: 0.9, tool: stroke(R_TOP, R_LOW, RZ) },
    ...rinseBeat(R_LOW, L_TOP, RZ),
    { dur: 1.0, tool: stroke(L_TOP, L_LOW, RZ) },
    { dur: 0.4, tool: hop(L_LOW, CHIN_LOW, [0, -0.02, 0.04], RZ) },
    { dur: 1.0, tool: stroke(CHIN_LOW, CHIN_TIP, RZ) },
    { dur: 0.7, tool: hop(CHIN_TIP, R_TOP, [-0.03, 0.01, 0.05], RZ) },
  ],
  free: (f) => ({ p: onCounter(f, "L"), w: 1 }),
  prep: {
    dur: 1.2,
    frame(f, k, g) {
      const pump = g.m(BASIN.pump);
      const press = [pump[0], pump[1] - 0.012 * Math.sin(span(k, 0.1, 0.45) * Math.PI), pump[2]] as Vec3;
      const pat = headAt(f, [ANCHOR.cheekL[0] + 0.022, ANCHOR.cheekL[1] + 0.012 * Math.sin(k * Math.PI * 6), ANCHOR.cheekL[2] + 0.01]);
      const p = k < 0.1 ? mid3(onCounter(f, "L"), press, k / 0.1, 0.06) : k < 0.45 ? press : k < 0.65 ? mid3(press, pat, (k - 0.45) / 0.2, 0.06) : k < 0.85 ? pat : mid3(pat, onCounter(f, "L"), (k - 0.85) / 0.15, 0.04);
      arm(f, "L", p, 1, [0.6, 0.3, 0.4], k > 0.5 && k < 0.9 ? BASIN.high.L : BASIN.elbowL);
    },
  },
};

const TR = GRIPS.trimmer;
const JAW_R: Aim = { at: [ANCHOR.jawR[0] - 0.006, ANCHOR.jawR[1] + 0.04, ANCHOR.jawR[2] - 0.02], axis: [0.95, 0.2, -0.1], up: [0, 1, 0.2] };
const JAW_R2: Aim = { at: [ANCHOR.jawR[0] + 0.01, ANCHOR.jawR[1] - 0.005, ANCHOR.jawR[2] + 0.05], axis: [0.8, 0.5, -0.2], up: [0, 0.6, 0.8] };
const JAW_L: Aim = { at: [ANCHOR.jawL[0] + 0.006, ANCHOR.jawL[1] + 0.04, ANCHOR.jawL[2] - 0.02], axis: [-0.95, 0.2, -0.1], up: [0, 1, 0.2] };
const JAW_L2: Aim = { at: [ANCHOR.jawL[0] - 0.01, ANCHOR.jawL[1] - 0.005, ANCHOR.jawL[2] + 0.05], axis: [-0.8, 0.5, -0.2], up: [0, 0.6, 0.8] };
const CHIN_F: Aim = { at: [0, ANCHOR.chin[1] + 0.012, ANCHOR.chin[2] + 0.006], axis: [0, 0.3, -1], up: [0, 1, 0] };
const LIP_UP: Aim = { at: [0, ANCHOR.lip[1] + 0.022, ANCHOR.lip[2] - 0.004], axis: [0, -0.2, -1], up: [0, 1, 0] };

function buzz(base: Beat["tool"], amount = 0.0012, rate = 90): Beat["tool"] {
  return (f, k, g) => {
    const h = base(f, k, g);
    const j = Math.sin(k * rate) * amount;
    return { at: [h.at[0] + j, h.at[1] + j * 0.5, h.at[2]], quat: h.quat, grip: [h.grip[0] + j, h.grip[1] + j * 0.5, h.grip[2]] };
  };
}

const TRIM_TOOL: Tool = {
  id: "beard_trim",
  elbow: [-0.75, -0.85, 0.2],
  prop: "trimmer",
  grip: TR,
  side: "R",
  spot: "right",
  home: HOMES.trimmer,
  enter: 3.6,
  exit: 3,
  first: JAW_R,
  look: {
    lean: [[0, 0.08], [6, 0.08]],
    up: [[0, 0.05], [1.4, 0.05], [1.9, 0.2], [3.4, 0.2], [3.9, 0.12], [4.8, 0.12], [5.4, 0.05], [6, 0.05]],
    side: [[0, -0.12], [1.4, -0.12], [1.9, 0.12], [3.4, 0.12], [3.9, 0], [6, -0.12]],
  },
  beats: [
    { dur: 0.7, tool: buzz(stroke(JAW_R, JAW_R2, TR)) },
    { dur: 0.35, tool: hop(JAW_R2, JAW_R, [-0.02, 0, 0.01], TR) },
    { dur: 0.6, tool: buzz(stroke(JAW_R, JAW_R2, TR)) },
    { dur: 0.5, tool: hop(JAW_R2, JAW_L, [0, -0.03, 0.06], TR) },
    { dur: 0.7, tool: buzz(stroke(JAW_L, JAW_L2, TR)) },
    { dur: 0.35, tool: hop(JAW_L2, JAW_L, [0.02, 0, 0.01], TR) },
    { dur: 0.6, tool: buzz(stroke(JAW_L, JAW_L2, TR)) },
    { dur: 0.45, tool: hop(JAW_L2, CHIN_F, [0, -0.02, 0.04], TR) },
    { dur: 0.5, tool: buzz(stroke(CHIN_F, { ...CHIN_F, at: [0.012, CHIN_F.at[1] - 0.012, CHIN_F.at[2]] }, TR)) },
    { dur: 0.4, tool: hop({ ...CHIN_F, at: [0.012, CHIN_F.at[1] - 0.012, CHIN_F.at[2]] }, LIP_UP, [0, 0, 0.03], TR) },
    { dur: 0.35, tool: buzz(stroke(LIP_UP, { ...LIP_UP, at: [-0.02, LIP_UP.at[1], LIP_UP.at[2]] }, TR)) },
    { dur: 0.5, tool: hop({ ...LIP_UP, at: [-0.02, LIP_UP.at[1], LIP_UP.at[2]] }, JAW_R, [-0.03, -0.01, 0.04], TR) },
  ],
  free: (f) => ({ p: onCounter(f, "L"), w: 1 }),
};

const CB = GRIPS.comb;
const FRONT: Aim = { at: [-0.01, ANCHOR.crown[1] - 0.012, ANCHOR.brow[2] - 0.035], axis: [0, -1, 0.15], up: [1, 0, 0] };
const BACK: Aim = { at: [-0.01, ANCHOR.crown[1] - 0.006, ANCHOR.crown[2] - 0.11], axis: [0, -0.85, -0.5], up: [1, 0, 0] };
const SIDE_F: Aim = { at: [ANCHOR.temple[0], ANCHOR.temple[1] + 0.02, ANCHOR.temple[2] + 0.07], axis: [1, -0.1, 0], up: [0, 1, 0.2] };
const SIDE_B: Aim = { at: [ANCHOR.temple[0] + 0.004, ANCHOR.temple[1] - 0.02, ANCHOR.temple[2] - 0.08], axis: [1, -0.1, 0], up: [0, 1, -0.1] };
const PART: Aim = { at: [0.04, ANCHOR.crown[1] - 0.01, ANCHOR.brow[2] - 0.04], axis: [0, -1, 0.1], up: [1, 0, 0.3] };
const PART_B: Aim = { at: [0.05, ANCHOR.crown[1] - 0.004, ANCHOR.crown[2] - 0.09], axis: [0, -0.9, -0.4], up: [1, 0, 0.3] };

const COMB_TOOL: Tool = {
  id: "hair_comb",
  prop: "comb",
  grip: CB,
  side: "R",
  spot: "right",
  home: HOMES.comb,
  enter: 3,
  exit: 2.6,
  first: FRONT,
  look: {
    lean: [[0, 0], [5, 0]],
    up: [[0, 0.06], [1.0, 0.02], [1.4, 0.06], [2.4, 0.06], [2.8, 0.06], [3.8, 0.02], [5, 0.06]],
    side: [[0, 0], [1.2, 0], [1.6, -0.18], [2.6, -0.18], [3.0, 0.08], [3.9, 0.08], [4.6, 0], [5, 0]],
  },
  beats: [
    { dur: 1.0, tool: stroke(FRONT, BACK, CB) },
    { dur: 0.45, tool: hop(BACK, SIDE_F, [-0.06, 0.04, 0.03], CB) },
    { dur: 0.9, tool: stroke(SIDE_F, SIDE_B, CB) },
    { dur: 0.45, tool: hop(SIDE_B, PART, [-0.04, 0.06, 0.06], CB) },
    { dur: 1.0, tool: stroke(PART, PART_B, CB) },
    {
      dur: 1.2,
      tool: hop(PART_B, FRONT, [-0.05, 0.08, 0.04], CB),
      free: (f, k) => {
        const w = window(k, 0.05, 0.95, 0.25);
        const p = headAt(f, [0.07 - 0.06 * k, ANCHOR.crown[1] + 0.005, ANCHOR.brow[2] - 0.04 - 0.1 * k]);
        return { p: w < 1 ? mid3(onCounter(f, "L"), p, w, 0.05) : p, w: 1, wrist: [1.2 * w, 0, 0.4 * w], elbow: BASIN.high.L };
      },
    },
  ],
  free: (f) => ({ p: onCounter(f, "L"), w: 1 }),
};

const DR = GRIPS.hair_dryer;

function blow(local: Vec3, out: Vec3, dist = 0.17): Aim {
  const n = Math.hypot(out[0], out[1], out[2]);
  const u: Vec3 = [out[0] / n, out[1] / n, out[2] / n];
  return { at: [local[0] + u[0] * dist, local[1] + u[1] * dist, local[2] + u[2] * dist], axis: [-u[0], -u[1], -u[2]], up: [0, 1, 0] };
}

const D_TOP = blow([0.0, ANCHOR.crown[1], ANCHOR.crown[2] + 0.04], [0.55, 0.75, 0.35]);
const D_SIDE = blow([ANCHOR.temple[0] * -1, ANCHOR.temple[1], ANCHOR.temple[2]], [1, 0.25, 0.25]);
const D_FRONT = blow([0.02, ANCHOR.crown[1] - 0.02, ANCHOR.brow[2] - 0.02], [0.35, 0.35, 0.85]);
const D_BACK = blow([0.06, ANCHOR.crown[1] - 0.03, ANCHOR.crown[2] - 0.1], [0.8, 0.45, -0.25]);

function sweep(from: Aim, to: Aim): Beat["tool"] {
  return (f, k) => {
    const wob = Math.sin(k * Math.PI * 6) * 0.015;
    const a = onFace(f, DR, { ...from, at: [from.at[0], from.at[1] + wob, from.at[2]] });
    const b = onFace(f, DR, { ...to, at: [to.at[0], to.at[1] + wob, to.at[2]] });
    return toward(a, b, k);
  };
}

function ruffle(spot: Vec3, amp: number): Beat["free"] {
  return (f, k) => {
    const a = k * Math.PI * 8;
    const p = headAt(f, [spot[0] + Math.sin(a) * amp, spot[1] + 0.008 + Math.abs(Math.cos(a)) * 0.006, spot[2] + Math.cos(a * 0.5) * amp]);
    return { p, w: 1, wrist: [1.1, 0, -0.4], elbow: BASIN.high.R };
  };
}

const DRY_TOOL: Tool = {
  id: "hair_dry",
  prop: "hair_dryer",
  grip: DR,
  side: "L",
  spot: "left",
  home: HOMES.dryer,
  enter: 3.6,
  exit: 3,
  first: D_SIDE,
  elbow: [1, -0.5, -0.35],
  wrist: [0, 0, 0],
  look: {
    lean: [[0, 0.06], [6, 0.06]],
    up: [[0, 0.04], [6, 0.04]],
    side: [[0, 0.1], [1.5, 0.14], [3.0, 0.04], [4.5, -0.02], [6, 0.1]],
  },
  beats: [
    { dur: 1.5, tool: sweep(D_SIDE, D_TOP), free: ruffle([-0.04, ANCHOR.crown[1] - 0.01, ANCHOR.crown[2] + 0.02], 0.02) },
    { dur: 1.5, tool: sweep(D_TOP, D_FRONT), free: ruffle([-0.02, ANCHOR.crown[1] - 0.012, ANCHOR.brow[2] - 0.05], 0.02) },
    { dur: 1.5, tool: sweep(D_FRONT, D_BACK), free: ruffle([-0.05, ANCHOR.crown[1] - 0.02, ANCHOR.crown[2] - 0.05], 0.02) },
    { dur: 1.5, tool: sweep(D_BACK, D_SIDE), free: ruffle([-0.04, ANCHOR.crown[1] - 0.01, ANCHOR.crown[2] + 0.02], 0.02) },
  ],
  free: (f) => ({ p: near(f, 0.16, 0.12, 0.92), w: 0 }),
};

export const TOOLS: Tool[] = [SHAVE_TOOL, TRIM_TOOL, COMB_TOOL, DRY_TOOL];

export const JAR = {
  mask: { enter: 4.4, loop: 7, exit: 3.4 },
  cream: { enter: 4, loop: 6, exit: 3.2 },
  enterMarks: [0, 0.15, 0.28, 0.42, 0.52, 0.64, 0.82, 1],
  exitMarks: [0, 0.16, 0.3, 0.42, 0.55, 0.72, 0.86, 1],
};

type JarMove = {
  id: string;
  prop: "cream" | "mask";
  enter: number;
  loop: number;
  exit: number;
  dabs: { dur: number; at: Vec3 | null; rub?: number }[];
  rest?: [number, number];
};

const JAR_HELD: Vec3 = [-0.06, 0.24, 1.03];

function jarHold(f: Frame): Hold {
  return carry(GRIPS.jar, near(f, JAR_HELD[0], JAR_HELD[1], JAR_HELD[2]), f.heading, [0, 0, 0]);
}

function jarTop(f: Frame, prop: "cream" | "mask"): Vec3 {
  const h = jarHold(f);
  const q = prop === "mask" ? Q.mask : Q.jar;
  return [h.at[0], h.at[1] + q.h + 0.01, h.at[2]];
}

function fingertip(_f: Frame, p: Vec3): Vec3 {
  return [p[0], p[1] + 0.06, p[2]];
}

function dabPoint(f: Frame, local: Vec3, rub: number, k: number): Vec3 {
  const a = k * Math.PI * 2 * rub;
  return headAt(f, [local[0] + Math.sin(a) * 0.012 * (local[0] === 0 ? 1 : 0.4), local[1] + Math.cos(a) * 0.012, local[2] + (local[0] === 0 ? 0 : Math.sin(a) * 0.01)]);
}

function jarBody(m: JarMove, g: Geo, t: number, lt: number): Frame {
  const rest = m.rest ? window(lt, m.rest[0], m.rest[1], 0.35) : 0;
  const f = at(g, g.work, t, 0.06 - 0.06 * rest);
  mirror(f, BASIN.mirror.w * (1 - rest), 0.04 - 0.08 * rest, 0);
  f.eyes = 1 - rest;
  return f;
}

function jarLoop(m: JarMove, g: Geo, t: number): Frame {
  const f = jarBody(m, g, t, t);
  const top = jarTop(f, m.prop);
  let acc = 0;
  let i = m.dabs.length - 1;
  let k = 1;
  for (let j = 0; j < m.dabs.length; j++) {
    if (t < acc + m.dabs[j].dur) {
      i = j;
      k = (t - acc) / m.dabs[j].dur;
      break;
    }
    acc += m.dabs[j].dur;
  }
  const d = m.dabs[i];
  const prev = m.dabs[(i - 1 + m.dabs.length) % m.dabs.length];
  const point = (x: { at: Vec3 | null; rub?: number }, kk: number) => (x.at ? dabPoint(f, x.at, x.rub ?? 0, kk) : fingertip(f, top));
  const from = point(prev, 1);
  const to = d.at ? point(d, Math.min(1, Math.max(0, (k - 0.3) / 0.7))) : fingertip(f, top);
  const travel = d.at ? span(k, 0, 0.3) : span(k, 0, 0.6);
  const dip = d.at ? 0 : Math.sin(span(k, 0.5, 1) * Math.PI) * 0.03;
  const p = travel < 1 ? mid3(from, to, travel, 0.03) : to;
  const up = raised(p, top[1] + 0.05, top[1] + 0.25);
  arm(f, "R", [p[0], p[1] - dip, p[2]], 1, lerp3([0.7, 0, 0], [1.0, 0, 0.5], up), lerp3(BASIN.elbowR, BASIN.cheek.R, up));
  const jh = jarHold(f);
  arm(f, "L", jh.grip, 1, [0, 0, 0.3], [1, -0.9, -0.1]);
  f.held = [held(`${m.prop}_jar`, "L", f, jh), setOn(`${m.prop}_lid`, f, lidAt(g), g.yaw)];
  return f;
}

function lidAt(g: Geo): Vec3 {
  return g.m(BASIN.lid);
}

function jarFrame(m: JarMove): MoveDef["frame"] {
  return (ctx: Ctx, phase: Phase, t: number, info: Info): Frame => {
    const g = geoOf(ctx);
    const H = HOMES[m.prop](g);
    const lidH = (f: Frame) => setOn(`${m.prop}_lid`, f, lidAt(g), g.yaw);
    const q0 = m.prop === "mask" ? Q.mask : Q.jar;
    const grab = (f: Frame) => near(f, 0.15, 0.2, 0.95);
    if (phase === "loop") return jarLoop(m, g, t);
    if (phase === "enter") {
      const q = seg(t / m.enter, JAR.enterMarks);
      if (q.i === 0) return step(at(g, g.s.stand, t), mirror(at(g, g.right, t, 0.2), 0.5), q.k);
      if (q.i === 1) {
        const f = mirror(at(g, g.right, t, 0.2 + 0.12 * Math.sin(Math.PI * q.k)), 0.5);
        return arm(f, "R", mid3(grab(f), H.grip, q.k, 0.06), span(q.k, 0, 0.6), [0.3, 0, 0]);
      }
      if (q.i === 2) {
        const f = step(mirror(at(g, g.right, t, 0.2), 0.5), mirror(at(g, g.work, t)), q.k);
        const to = carry(GRIPS.jar, near(f, 0.02, 0.26, 1.03), f.heading, [0, 0, 0]);
        const h = toward(H, to, q.k, 0.06);
        arm(f, "R", h.grip, 1, [0.3, 0, 0]);
        f.held = [held(`${m.prop}_jar_closed`, "R", f, h)];
        return f;
      }
      if (q.i === 3) {
        const f = mirror(at(g, g.work, t));
        const from = carry(GRIPS.jar, near(f, 0.02, 0.26, 1.03), f.heading, [0, 0, 0]);
        const h = toward(from, jarHold(f), q.k, 0.01);
        arm(f, "R", h.grip, 1 - span(q.k, 0.6, 1), [0.3, 0, 0]);
        arm(f, "L", mid3(near(f, -0.15, 0.2, 0.95), jarHold(f).grip, Math.min(1, q.k * 1.5), 0.03), span(q.k, 0, 0.5), [0, 0, 0.3], [1, -0.9, -0.1]);
        f.held = [held(`${m.prop}_jar_closed`, q.k < 0.6 ? "R" : "L", f, h)];
        return f;
      }
      if (q.i === 4) {
        const f = mirror(at(g, g.work, t));
        const jh = jarHold(f);
        arm(f, "L", jh.grip, 1, [0, 0, 0.3], [1, -0.9, -0.1]);
        const lidTop: Vec3 = [jh.at[0], jh.at[1] + q0.h + q0.lid + 0.02, jh.at[2]];
        arm(f, "R", mid3(near(f, 0.15, 0.2, 0.95), lidTop, span(q.k, 0, 0.5), 0.04), 1, [0.9 * span(q.k, 0.5, 1) * Math.sin(q.k * Math.PI * 3), 0, 0.3]);
        f.held = [held(`${m.prop}_jar_closed`, "L", f, jh)];
        return f;
      }
      if (q.i === 5) {
        const f = mirror(at(g, g.work, t, 0.15 * Math.sin(Math.PI * q.k)), 0.5);
        const jh = jarHold(f);
        arm(f, "L", jh.grip, 1, [0, 0, 0.3], [1, -0.9, -0.1]);
        const lidOn: Vec3 = [jh.at[0], jh.at[1] + q0.h, jh.at[2]];
        const lidDown = lidAt(g);
        const lp = mid3(lidOn, lidDown, q.k, 0.08);
        arm(f, "R", [lp[0], lp[1] + q0.lid + 0.02, lp[2]], 1, [0.3, 0, 0]);
        f.held = [held(`${m.prop}_jar`, "L", f, jh), setOn(`${m.prop}_lid`, f, lp, g.yaw)];
        return f;
      }
      const f = jarBody(m, g, t, 0);
      const jh = jarHold(f);
      arm(f, "L", jh.grip, 1, [0, 0, 0.3], [1, -0.9, -0.1]);
      const lidDown = lidAt(g);
      arm(f, "R", mid3([lidDown[0], lidDown[1] + q0.lid + 0.02, lidDown[2]], fingertip(f, jarTop(f, m.prop)), q.k, 0.05), 1, [0.7 * q.k, 0, 0]);
      f.held = [held(`${m.prop}_jar`, "L", f, jh), lidH(f)];
      return f;
    }
    if (info.cut) return step(at(g, g.work, t), at(g, g.s.stand, t), t / m.exit);
    const q = seg(t / m.exit, JAR.exitMarks);
    const cut = info.cut;
    if (q.i === 0) {
      const f = jarBody(m, g, t, m.loop);
      const jh = jarHold(f);
      arm(f, "L", jh.grip, 1, [0, 0, 0.3], [1, -0.9, -0.1]);
      const lidDown = lidAt(g);
      arm(f, "R", mid3(fingertip(f, jarTop(f, m.prop)), [lidDown[0], lidDown[1] + q0.lid + 0.02, lidDown[2]], q.k, 0.05), 1, [0.7 * (1 - q.k), 0, 0]);
      if (!cut) f.held = [held(`${m.prop}_jar`, "L", f, jh), lidH(f)];
      return f;
    }
    if (q.i === 1) {
      const f = mirror(at(g, g.work, t, 0.15 * Math.sin(Math.PI * q.k)), 0.5);
      const jh = jarHold(f);
      arm(f, "L", jh.grip, 1, [0, 0, 0.3], [1, -0.9, -0.1]);
      const lp = mid3(lidAt(g), [jh.at[0], jh.at[1] + q0.h, jh.at[2]], q.k, 0.08);
      arm(f, "R", [lp[0], lp[1] + q0.lid + 0.02, lp[2]], 1, [0.3, 0, 0]);
      if (!cut) f.held = [held(`${m.prop}_jar`, "L", f, jh), setOn(`${m.prop}_lid`, f, lp, g.yaw)];
      return f;
    }
    if (q.i === 2) {
      const f = mirror(at(g, g.work, t));
      const jh = jarHold(f);
      arm(f, "L", jh.grip, 1, [0, 0, 0.3], [1, -0.9, -0.1]);
      arm(f, "R", [jh.at[0], jh.at[1] + q0.h + q0.lid + 0.02, jh.at[2]], 1, [-0.9 * Math.sin(q.k * Math.PI * 3), 0, 0.3]);
      if (!cut) f.held = [held(`${m.prop}_jar_closed`, "L", f, jh)];
      return f;
    }
    if (q.i === 3) {
      const f = mirror(at(g, g.work, t));
      const to = carry(GRIPS.jar, near(f, 0.02, 0.26, 1.03), f.heading, [0, 0, 0]);
      const h = toward(jarHold(f), to, q.k, 0.01);
      arm(f, "R", q.k < 0.4 ? mid3([h.at[0], h.at[1] + 0.06, h.at[2]], h.grip, q.k / 0.4) : h.grip, 1, [0.3, 0, 0]);
      arm(f, "L", jarHold(f).grip, 1 - span(q.k, 0.5, 1), [0, 0, 0.3], [1, -0.9, -0.1]);
      if (!cut) f.held = [held(`${m.prop}_jar_closed`, q.k < 0.5 ? "L" : "R", f, h)];
      return f;
    }
    if (q.i === 4) {
      const f = step(mirror(at(g, g.work, t)), mirror(at(g, g.right, t, 0.2), 0.5), q.k);
      const from = carry(GRIPS.jar, near(f, 0.02, 0.26, 1.03), f.heading, [0, 0, 0]);
      const h = toward(from, H, q.k, 0.06);
      arm(f, "R", h.grip, 1, [0.3, 0, 0]);
      if (!cut) f.held = [held(`${m.prop}_jar_closed`, "R", f, h)];
      return f;
    }
    if (q.i === 5) {
      const f = mirror(at(g, g.right, t, 0.2), 0.5);
      return arm(f, "R", mid3(H.grip, grab(f), q.k, 0.05), 1 - span(q.k, 0.3, 1), [0.3, 0, 0]);
    }
    return step(at(g, g.right, t, 0.2), at(g, g.s.stand, t), q.k);
  };
}

const MASK_MOVE: JarMove = {
  id: "face_mask",
  prop: "mask",
  ...JAR.mask,
  dabs: [
    { dur: 0.6, at: null },
    { dur: 1.0, at: [ANCHOR.cheekR[0] + 0.01, ANCHOR.cheekR[1], ANCHOR.cheekR[2] + 0.02], rub: 1.5 },
    { dur: 0.5, at: null },
    { dur: 1.0, at: [ANCHOR.cheekL[0] - 0.01, ANCHOR.cheekL[1], ANCHOR.cheekL[2] + 0.02], rub: 1.5 },
    { dur: 0.5, at: null },
    { dur: 1.0, at: [0, ANCHOR.brow[1], ANCHOR.brow[2] + 0.01], rub: 1.5 },
    { dur: 0.8, at: [0, ANCHOR.chin[1] + 0.02, ANCHOR.chin[2] + 0.01], rub: 1 },
    { dur: 1.0, at: null },
    { dur: 0.6, at: null },
  ],
  rest: [5.4, 6.4],
};

const CREAM_MOVE: JarMove = {
  id: "cream",
  prop: "cream",
  ...JAR.cream,
  dabs: [
    { dur: 0.5, at: null },
    { dur: 0.4, at: [0, ANCHOR.brow[1], ANCHOR.brow[2] + 0.01] },
    { dur: 0.4, at: [ANCHOR.cheekR[0] + 0.01, ANCHOR.cheekR[1], ANCHOR.cheekR[2] + 0.02] },
    { dur: 0.4, at: [ANCHOR.cheekL[0] - 0.01, ANCHOR.cheekL[1], ANCHOR.cheekL[2] + 0.02] },
    { dur: 0.4, at: [0, ANCHOR.chin[1] + 0.02, ANCHOR.chin[2] + 0.01] },
    { dur: 1.2, at: [ANCHOR.cheekR[0] + 0.01, ANCHOR.cheekR[1] + 0.01, ANCHOR.cheekR[2] + 0.02], rub: 3 },
    { dur: 1.2, at: [ANCHOR.cheekL[0] - 0.01, ANCHOR.cheekL[1] + 0.01, ANCHOR.cheekL[2] + 0.02], rub: 3 },
    { dur: 0.9, at: [0, ANCHOR.brow[1], ANCHOR.brow[2] + 0.01], rub: 2 },
    { dur: 0.6, at: null },
  ],
};

export const JARS: JarMove[] = [MASK_MOVE, CREAM_MOVE];

function jarAway(m: JarMove, st: FxState): boolean {
  const E = JAR.enterMarks;
  const X = JAR.exitMarks;
  if (st.phase === "enter") return st.t >= m.enter * E[2] + BASIN.fade;
  if (st.phase === "exit") return !st.cut && st.t < m.exit * X[5] - BASIN.fade;
  return st.phase === "loop";
}

const allowHands = { body: /^hand\./, part: /^(vanity\.(counter|groom|soap|pump|basin)|tap\.)/ };

export const BASIN_MOVES: MoveDef[] = [
  { id: "face_wash", group: "idle_time", item: "washbasin", held: null, enter: FACE_WASH.enter, loop: FACE_WASH.loop, exit: FACE_WASH.exit, facing: "pose", allow: [allowHands], frame: faceWashFrame },
  ...TOOLS.map(
    (tool): MoveDef => ({ id: tool.id, group: "idle_time", item: "washbasin", held: tool.prop, enter: tool.enter, loop: loopLength(tool), exit: tool.exit, facing: "pose", allow: [allowHands], frame: fadeHeld(toolFrame(tool)) }),
  ),
  ...JARS.map((m): MoveDef => ({ id: m.id, group: "idle_time", item: "washbasin", held: `${m.prop}_jar`, enter: m.enter, loop: m.loop, exit: m.exit, facing: "pose", allow: [allowHands], frame: fadeHeld(jarFrame(m)) })),
];

const TOOL_PART: Record<string, string> = { shave: "razor", beard_trim: "trimmer", hair_comb: "comb", hair_dry: "dryer" };

export function basinFx(live: Live) {
  const stream = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.009, 0.16, 10), fxMat("#8fd0ea", 0.6, 0.55));
  stream.name = "fx.water.care";
  stream.position.set(0, TOP + 0.17, -0.09);
  live.overlay.add(stream);
  const parts = new Map<string, THREE.Object3D[]>();
  for (const n of [...Object.values(TOOL_PART), "cream", "creamlid", "mask", "masklid"]) parts.set(n, named(live, `vanity.groom.${n}`));
  const show = (n: string, v: boolean) => {
    for (const o of parts.get(n) ?? []) o.visible = v;
  };
  return (st: FxState) => {
    const on = st.move === "face_wash" && st.phase !== "idle";
    const k = st.phase === "enter" ? st.t / FACE_WASH.enter : st.phase === "exit" ? st.t / FACE_WASH.exit : 0;
    const rinsing = st.move === "shave" && st.phase === "loop" && st.t > 2.3 && st.t < 3.4;
    stream.visible = rinsing || (on && ((st.phase === "enter" && k > FACE_WASH.marks[2]) || st.phase === "loop" || (st.phase === "exit" && k < FACE_WASH.exitMarks[1] * 0.8 && !st.cut)));
    for (const [id, n] of Object.entries(TOOL_PART)) {
      const tool = TOOLS.find((x) => x.id === id)!;
      show(n, !(st.move === id && st.phase !== "idle" && homeAway(tool, st)));
    }
    for (const m of JARS) {
      const busy = st.move === m.id && st.phase !== "idle";
      show(m.prop, !(busy && jarAway(m, st)));
      show(`${m.prop}lid`, !(busy && jarAway(m, st)));
    }
  };
}

