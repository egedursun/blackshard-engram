import * as THREE from "three";
import type { Vec3 } from "../../../character/pose";
import { fxMat } from "../../../fx/glow";
import { CARE_GRIP, CARE_PROPS } from "../../../fx/props/care";
import { COUNTER_T, GROOM, VANITY_TOP } from "../../../items/private/bath";
import type { Point } from "../../../layout";
import { blend, type Frame } from "../../frame";
import { mixHold, type Grip, type Hold } from "../../face";
import { nudge } from "../../stance";
import { spotOf } from "../kit";
import type { Ctx, FxState, Info, Live, MoveDef, Phase, Spot } from "../types";
import { along, fadeHeld, lookTo, near, reachTo, seg, stand } from "../private/util";
import { ANCHOR, carry, headAt, held, lerp3, mid3, named, onFace, path1, path3, raised, setOn, span, toward, window, type Aim, type Key } from "./common";
import * as Facet from "../../../items/facet";

const Q = CARE_PROPS;
const TOP = VANITY_TOP + COUNTER_T;

export const BASIN = {
  close: 0.18,
  face: 1,
  side: 0.27,
  back: 0.02,
  bend: 0.9,
  stride: 0.25,
  ruffle: [-1, 0, -0.2] as Vec3,
  drop: { R: [-1, -0.3, 0.1] as Vec3, L: [1, -0.3, 0.1] as Vec3 },
  lift: 0.06,
  travel: 0.4,
  above: 0.08,
  lidGrip: 0.02,
  mirror: { ahead: 1.0, up: 1.62, w: 0.7 },
  under: [0, 0.17, 0.03] as Vec3,
  rinse: [0, 0.24, 0.03] as Vec3,
  lid: [0.25, 0, 0.22] as Vec3,
  lidBend: 0.85,
  pour: -0.45,
  arc: 0.025,
  lidElbow: [-1, -0.2, -0.3] as Vec3,
  elbowR: [-1, -0.8, -0.25] as Vec3,
  elbowL: [1, -0.8, -0.25] as Vec3,
  high: { R: [-1, -0.35, -0.45] as Vec3, L: [1, -0.35, -0.45] as Vec3 },
  cheek: { R: [-0.9, -0.6, 0.2] as Vec3, L: [0.9, -0.6, 0.2] as Vec3 },
  fade: 0.12,
};

export const FACE_WASH = { enter: 2.8, loop: 6, exit: 2.6, marks: [0, 0.4, 1], loopMarks: [0, 0.7, 1.3, 2.4, 3.0, 3.7, 4.3, 5.4, 6.0], exitMarks: [0, 0.35, 0.55, 1] };

type Geo = { s: Spot; work: Point; right: Point; left: Point; m(v: Vec3): Vec3; yaw: number };

function geoOf(ctx: Ctx): Geo {
  const s = spotOf(ctx);
  const work = along(s.pose, s.poseLook, BASIN.close);
  return {
    s,
    work,
    right: along(s.pose, s.poseLook, BASIN.close - BASIN.back, BASIN.side),
    left: along(s.pose, s.poseLook, BASIN.close - BASIN.back, -BASIN.side),
    m: (v) => s.model(v[0], TOP + v[1], v[2]),
    yaw: s.place.yaw,
  };
}

function at(g: Geo, p: Point, t: number, lean = 0): Frame {
  const f = stand(p, g.s.poseLook, t);
  if (p !== g.s.stand) f.face = BASIN.face;
  if (lean) {
    nudge(f.body, "hips", 0.2 * lean);
    nudge(f.body, "spine", 0.16 * lean);
    nudge(f.body, "chest", 0.1 * lean);
    f.body.hips = [0, -0.015 * lean, -0.07 * lean];
  }
  return f;
}

function shuffle(a: Frame, b: Frame, k: number): Frame {
  const f = blend(a, b, span(k, 0, 1));
  const dist = Math.hypot(b.x - a.x, b.y - a.y);
  if (dist < 0.02) return f;
  const n = Math.max(1, Math.round(dist / BASIN.stride));
  const lift = Math.abs(Math.sin(k * n * Math.PI));
  const side = Math.floor(k * n) % 2 === 0 ? "L" : "R";
  const foot = f.feet[side];
  if (foot) foot.p = [foot.p[0], foot.p[1] + BASIN.lift * lift * Math.min(1, dist / 0.2), foot.p[2]];
  return f;
}

function out(f: Frame, side: "L" | "R"): Vec3 {
  return near(f, side === "R" ? 0.3 : -0.3, 0.3, 1.05);
}

function cutAway(g: Geo, t: number, k: number): Frame {
  const f = shuffle(at(g, g.work, t), at(g, g.s.stand, t), k);
  const w = 1 - span(k, 0.3, 0.8);
  for (const side of ["L", "R"] as const) arm(f, side, near(f, side === "R" ? 0.3 : -0.3, 0.2, 1.0), w, [0, 0, 0], BASIN.drop[side]);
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
  can: { tip: [0, Q.can.h, 0], axis: [0, 1, 0], up: [0, 0, 1], grip: CARE_GRIP.can },
  palm: { tip: [0, Q.jar.h, 0], axis: [0, 1, 0], up: [0, 0, 1], grip: CARE_GRIP.palm },
};

const CARRY: Record<"L" | "R", Vec3> = { R: [0.3, 0.2, 0.2], L: [0.3, -0.2, -0.2] };

function ready(f: Frame, side: "L" | "R", g: Grip, rot: Vec3 = CARRY[side]): Hold {
  return carry(g, near(f, side === "R" ? 0.12 : -0.12, 0.3, 1.12), f.heading, rot);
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
    R: headAt(f, [ANCHOR.cheekR[0] - 0.008, ANCHOR.cheekR[1] + lift + rub, ANCHOR.cheekR[2] + 0.015]),
    L: headAt(f, [ANCHOR.cheekL[0] + 0.008, ANCHOR.cheekL[1] + lift - rub, ANCHOR.cheekL[2] + 0.015]),
  };
}

function washing(g: Geo, t: number): Frame {
  const M = FACE_WASH.loopMarks;
  const second = t >= M[4];
  const local = second ? t - M[4] : t;
  const lean = 0.95 + 0.1 * window(local, M[1], M[3] + 0.2, 0.35);
  const f = at(g, g.work, t, lean);
  lookTo(f, g.m([0, 0.05, 0.02]), 0.6 * (1 - window(local, M[1], M[3], 0.3)));
  const c = cupped(g, f, span(local, 0, M[1]));
  const lift = window(local, M[1] - 0.1, M[3] + 0.35, 0.55);
  const rub = Math.sin(((local - M[2]) / (M[3] - M[2])) * Math.PI * (second ? 3 : 2)) * 0.035 * window(local, M[2], M[3], 0.15);
  const p = palms(f, second ? 0.01 : 0, rub);
  arm(f, "R", lift > 0 ? mid3(c.R, p.R, lift) : c.R, 1, [0.3 * lift, 0, -0.3 * lift], [-1, -0.6, -0.5]);
  arm(f, "L", lift > 0 ? mid3(c.L, p.L, lift) : c.L, 1, [0.3 * lift, 0, 0.3 * lift], [1, -0.6, -0.5]);
  f.eyes = 1 - lift;
  return f;
}

function faceWashFrame(ctx: Ctx, phase: Phase, t: number, info: Info): Frame {
  const g = geoOf(ctx);
  const C = FACE_WASH;
  if (phase === "loop") return washing(g, t);
  if (phase === "enter") {
    const q = seg(t / C.enter, C.marks);
    if (q.i === 0) return shuffle(at(g, g.s.stand, t), mirror(at(g, g.work, t)), q.k);
    const lean = 0.95 * span(t / C.enter, C.marks[1], 1);
    const f = at(g, g.work, t, lean);
    lookTo(f, g.m([0, 0.05, 0.02]), 0.6 * span(t / C.enter, C.marks[1], C.marks[2]));
    const c = cupped(g, f, 0);
    const k = span(t / C.enter, C.marks[1], 1);
    arm(f, "R", mid3(near(f, 0.15, 0.2, 0.95), c.R, k, 0.04), k);
    return arm(f, "L", mid3(near(f, -0.15, 0.2, 0.95), c.L, k, 0.04), k);
  }
  if (info.cut) return cutAway(g, t, t / C.exit);
  const q = seg(t / C.exit, C.exitMarks);
  if (q.i === 0) {
    const f = at(g, g.work, t, 0.95 - 0.5 * q.k);
    lookTo(f, g.m([0, 0.05, 0.02]), 0.6 * (1 - q.k));
    const c = cupped(g, f, 0);
    const shake = Math.sin(q.k * Math.PI * 4) * 0.015;
    arm(f, "R", [c.R[0], c.R[1] + shake + 0.05 * q.k, c.R[2]], 1);
    return arm(f, "L", [c.L[0], c.L[1] - shake + 0.05 * q.k, c.L[2]], 1);
  }
  if (q.i === 1) {
    const f = mirror(at(g, g.work, t, 0.45 * (1 - q.k)), BASIN.mirror.w * q.k);
    const c = cupped(g, f, 0);
    arm(f, "R", mid3([c.R[0], c.R[1] + 0.05, c.R[2]], near(f, 0.15, 0.2, 0.95), q.k), 1 - span(q.k, 0.2, 1));
    return arm(f, "L", mid3([c.L[0], c.L[1] + 0.05, c.L[2]], near(f, -0.15, 0.2, 0.95), q.k), 1 - span(q.k, 0.2, 1));
  }
  return shuffle(mirror(at(g, g.work, t)), at(g, g.s.stand, t), q.k);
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
  reach?: number;
  before?: { dur: number; frame(g: Geo, k: number): Frame };
};

export const TOOL_MARKS = { enter: [0, 0.2, 0.34, 0.56, 1], exit: [0, 0.25, 0.45, 0.6, 0.76, 1] };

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
  const side = (tool.spot === "right" ? 1 : -1) * (tool.reach ?? BASIN.side);
  return along(g.s.pose, g.s.poseLook, BASIN.close - BASIN.back, side);
}

function freeAt(tool: Tool, f: Frame, g: Geo, lt: number) {
  const spans = beatSpans(tool.beats);
  const i = lt <= 0 ? 0 : spans.length - 1;
  const b = tool.beats[i];
  return b.free ? b.free(f, lt <= 0 ? 0 : 1, g) : tool.free(f, g);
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
      const B = tool.before?.dur ?? 0;
      if (tool.before && t < B) return tool.before.frame(g, t / B);
      const E = tool.enter - B;
      const q = seg((t - B) / E, TOOL_MARKS.enter);
      const start = tool.before ? g.work : g.s.stand;
      if (q.i === 0) return shuffle(at(g, start, t), mirror(at(g, spot, t, 0.25), 0.5), q.k);
      if (q.i === 1) {
        const f = mirror(at(g, spot, t, 0.25 + BASIN.bend * span(q.k, 0.2, 1)), 0.5);
        return arm(f, side, mid3(grab(f), H.grip, q.k, 0.06), span(q.k, 0, 0.6), [0.6, 0, 0]);
      }
      if (q.i === 2) {
        const f = shuffle(mirror(at(g, spot, t, 0.25 + BASIN.bend * (1 - span(q.k, 0, 0.6))), 0.5), mirror(at(g, g.work, t)), q.k);
        const h = toward(H, ready(f, side, tool.grip), q.k, 0.08);
        arm(f, side, h.grip, 1, [0.6 * (1 - q.k), 0, 0]);
        f.held = [held(tool.prop, side, f, h)];
        return f;
      }
      const f = toolBody(tool, g, t, 0);
      const h = toward(ready(f, side, tool.grip), firstHold(tool, f), q.k, 0.05);
      arm(f, side, h.grip, 1, [0.2, 0, (side === "R" ? 0.5 : -0.5) * q.k], tool.elbow ?? BASIN.high[side]);
      const free = freeAt(tool, f, g, 0);
      if (free && free.w > 0) arm(f, other, mid3(out(f, other), free.p, span(q.k, 0.3, 1)), free.w * span(q.k, 0, 0.4), free.wrist ?? [0, 0, 0], free.elbow);
      f.held = [held(tool.prop, side, f, h)];
      return f;
    }
    if (info.cut) return cutAway(g, t, t / tool.exit);
    const q = seg(t / tool.exit, TOOL_MARKS.exit);
    if (q.i === 0) {
      const f = toolBody(tool, g, t, loopEnd);
      mirror(f, BASIN.mirror.w * (1 - q.k));
      const from = firstHold(tool, f);
      const to = tool.rinse ? carry(tool.grip, g.m(BASIN.rinse), f.heading, [1.2, 0.3, 0]) : ready(f, side, tool.grip);
      const h = toward(from, to, q.k, 0.05);
      arm(f, side, h.grip);
      const free = freeAt(tool, f, g, loopEnd);
      if (free && free.w > 0) arm(f, other, mid3(free.p, out(f, other), span(q.k, 0, 0.7)), free.w * (1 - span(q.k, 0.6, 1)), free.wrist ?? [0, 0, 0], free.elbow);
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
      const f = shuffle(at(g, g.work, t), at(g, spot, t, 0.25 + BASIN.bend * span(q.k, 0.4, 1)), q.k);
      const h = toward(ready(f, side, tool.grip), H, q.k, 0.08);
      arm(f, side, h.grip, 1, [0.6 * q.k, 0, 0]);
      if (!info.cut) f.held = [held(tool.prop, side, f, h)];
      return f;
    }
    if (q.i === 3) {
      const f = at(g, spot, t, 0.25 + BASIN.bend * (1 - span(q.k, 0, 0.7)));
      return arm(f, side, mid3(H.grip, grab(f), q.k, 0.05), 1 - span(q.k, 0.3, 1), [0.6 * (1 - q.k), 0, 0]);
    }
    return shuffle(at(g, spot, t, 0.25), at(g, g.s.stand, t), q.k);
  };
}

function homeAway(tool: Tool, st: FxState): boolean {
  const B = tool.before?.dur ?? 0;
  const E = tool.enter - B;
  const M = TOOL_MARKS;
  if (st.phase === "enter") return st.t >= B + E * M.enter[2] + BASIN.fade;
  if (st.phase === "exit") return !st.cut && st.t < tool.exit * M.exit[3] - BASIN.fade;
  return st.phase === "loop";
}

function stroke(from: Aim, to: Aim, g: Grip): Beat["tool"] {
  return (f, k) => toward(onFace(f, g, from), onFace(f, g, to), k);
}

function blendDir(a: Vec3, b: Vec3): Vec3 {
  const s: Vec3 = [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
  const n = Math.hypot(s[0], s[1], s[2]);
  return n < 0.2 ? a : [s[0] / n, s[1] / n, s[2] / n];
}

function hop(from: Aim, to: Aim, out: Vec3, g: Grip): Beat["tool"] {
  const mid: Aim = { at: [(from.at[0] + to.at[0]) / 2 + out[0], (from.at[1] + to.at[1]) / 2 + out[1], (from.at[2] + to.at[2]) / 2 + out[2]], axis: blendDir(from.axis, to.axis), up: blendDir(from.up, to.up) };
  return (f, k) => {
    const a = onFace(f, g, from);
    const b = onFace(f, g, to);
    const c = onFace(f, g, mid);
    const pos = path3(k, [
      [0, a.grip],
      [0.5, c.grip],
      [1, b.grip],
    ]);
    return k < 0.5 ? mixHold(a, c, span(k, 0, 0.5), pos) : mixHold(c, b, span(k, 0.5, 1), pos);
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

export const FOAM = { dur: 4.2, marks: [0, 0.15, 0.3, 0.47, 0.6, 0.72, 1], press: 0.6, palm: [0.04, 0.3, 1.08] as Vec3, can: [-0.02, 0.32, 1.1] as Vec3 };

function canHome(g: Geo): Hold {
  return home(g, [GROOM.foam.x, 0, GROOM.foam.z], [0, 0, 0], CARE_GRIP.can);
}

function canFront(f: Frame): Hold {
  return carry(GRIPS.can, near(f, FOAM.can[0], FOAM.can[1], FOAM.can[2]), f.heading, [0, 0, 0]);
}

function palmUp(f: Frame): Vec3 {
  return near(f, FOAM.palm[0], FOAM.palm[1], FOAM.palm[2]);
}

function foamOn(f: Frame, p: Vec3, opacity: number) {
  return setOn("foam", f, [p[0], p[1] + 0.012, p[2]], f.heading, opacity);
}

function foaming(g: Geo, k: number): Frame {
  const M = FOAM.marks;
  const q = seg(k, M);
  const t = k * FOAM.dur;
  const C = canHome(g);
  const restL = (f: Frame) => near(f, -0.15, 0.2, 0.95);
  const restR = (f: Frame) => near(f, 0.15, 0.2, 0.95);
  if (q.i === 0) return shuffle(at(g, g.s.stand, t), mirror(at(g, g.work, t)), q.k);
  if (q.i === 1) {
    const f = mirror(at(g, g.work, t, BASIN.bend * 0.7 * span(q.k, 0.2, 1)), 0.5);
    const up = lifted(C, BASIN.above).grip;
    return arm(f, "L", q.k < 0.6 ? mid3(restL(f), up, q.k / 0.6, 0.03) : mid3(up, C.grip, (q.k - 0.6) / 0.4), span(q.k, 0, 0.4), [0, 0, 0.3]);
  }
  if (q.i === 2) {
    const f = mirror(at(g, g.work, t, BASIN.bend * 0.7 * (1 - span(q.k, 0, 0.5))), 0.6);
    const h = q.k < 0.3 ? toward(C, lifted(C, BASIN.above), q.k / 0.3) : toward(lifted(C, BASIN.above), canFront(f), (q.k - 0.3) / 0.7, 0.03);
    arm(f, "L", h.grip, 1, [0, 0, 0.3]);
    arm(f, "R", mid3(restR(f), palmUp(f), span(q.k, 0.2, 0.7), 0.02), span(q.k, 0, 0.4), [-0.6, 0, -0.6]);
    f.held = [held("foam_can", "L", f, h)];
    if (q.k > FOAM.press) f.held.push(foamOn(f, palmUp(f), span(q.k, FOAM.press, 1)));
    return f;
  }
  if (q.i === 3) {
    const f = mirror(at(g, g.work, t, BASIN.bend * 0.7 * span(q.k, 0.3, 1)), 0.5);
    const h = q.k < 0.7 ? toward(canFront(f), lifted(C, BASIN.above), q.k / 0.7, 0.03) : toward(lifted(C, BASIN.above), C, (q.k - 0.7) / 0.3);
    arm(f, "L", h.grip, 1, [0, 0, 0.3]);
    arm(f, "R", palmUp(f), 1, [-0.6, 0, -0.6]);
    f.held = [held("foam_can", "L", f, h), foamOn(f, palmUp(f), 1)];
    return f;
  }
  const f = mirror(at(g, g.work, t, q.i === 4 ? BASIN.bend * 0.7 * (1 - span(q.k, 0, 0.3)) : 0), 0.6);
  if (q.i === 4) {
    const up = lifted(C, BASIN.above).grip;
    arm(f, "L", q.k < 0.3 ? mid3(C.grip, up, q.k / 0.3) : mid3(up, restL(f), (q.k - 0.3) / 0.7, 0.02), 1 - span(q.k, 0.3, 0.8), [0, 0, 0.3]);
    arm(f, "R", mid3(palmUp(f), headAt(f, [ANCHOR.cheekR[0] - 0.02, ANCHOR.cheekR[1], ANCHOR.cheekR[2] + 0.05]), q.k), 1, [-0.6 * (1 - q.k), 0, -0.6 * (1 - q.k)], lerp3(BASIN.elbowR, BASIN.cheek.R, q.k));
    f.held = [foamOn(f, palmUp(f), 1 - span(q.k, 0.5, 1))];
    return f;
  }
  const rub = Math.sin(q.k * Math.PI * 6) * 0.015;
  const cheek: Vec3 = [ANCHOR.cheekR[0] - 0.02, ANCHOR.cheekR[1], ANCHOR.cheekR[2] + 0.05];
  const chin: Vec3 = [0, ANCHOR.chin[1] + 0.01, ANCHOR.chin[2] + 0.05];
  const along = path3(q.k, [
    [0, cheek],
    [0.22, cheek],
    [0.36, chin],
    [0.46, chin],
    [0.6, cheek],
  ]);
  const onFaceP = headAt(f, [along[0], along[1] + rub * (1 - span(q.k, 0.55, 0.62)), along[2]]);
  const p = q.k < 0.6 ? onFaceP : mid3(onFaceP, restR(f), (q.k - 0.6) / 0.2, 0.02);
  arm(f, "R", p, 1 - span(q.k, 0.78, 1), [0, 0, 0], lerp3(BASIN.cheek.R, BASIN.elbowR, span(q.k, 0.6, 0.8)));
  return f;
}

const SHAVE_TOOL: Tool = {
  id: "shave",
  reach: 0.3,
  elbow: [-0.9, -0.6, 0.2],
  prop: "razor",
  grip: RZ,
  side: "R",
  spot: "right",
  home: HOMES.razor,
  enter: 7.8,
  exit: 3.7,
  rinse: true,
  first: R_TOP,
  look: {
    lean: [[0, 0], [2.3, 0], [2.7, 0.95], [3.5, 0.95], [3.9, 0], [7, 0]],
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
  free: () => null,
  before: { dur: FOAM.dur, frame: foaming },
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
  reach: 0.3,
  elbow: [-0.9, -0.6, 0.2],
  prop: "trimmer",
  grip: TR,
  side: "R",
  spot: "right",
  home: HOMES.trimmer,
  enter: 3.6,
  exit: 3.5,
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
  free: () => null,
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
  reach: 0.34,
  prop: "comb",
  grip: CB,
  side: "R",
  spot: "right",
  home: HOMES.comb,
  enter: 3,
  exit: 3.1,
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
    { dur: 1.2, tool: hop(PART_B, FRONT, [-0.05, 0.08, 0.04], CB) },
  ],
  free: () => null,
};

const DR = GRIPS.hair_dryer;

function blow(local: Vec3, out: Vec3, dist = 0.17): Aim {
  const n = Math.hypot(out[0], out[1], out[2]);
  const u: Vec3 = [out[0] / n, out[1] / n, out[2] / n];
  return { at: [local[0] + u[0] * dist, local[1] + u[1] * dist, local[2] + u[2] * dist], axis: [-u[0], -u[1], -u[2]], up: [0, 1, 0] };
}

const D_TOP = blow([0.03, ANCHOR.crown[1], ANCHOR.crown[2] + 0.04], [0.85, 0.4, 0.3], 0.15);
const D_SIDE = blow([ANCHOR.temple[0] * -1, ANCHOR.temple[1], ANCHOR.temple[2]], [1, 0.25, 0.25]);
const D_FRONT = blow([0.04, ANCHOR.crown[1] - 0.03, ANCHOR.brow[2] - 0.03], [0.75, 0.25, 0.6], 0.14);
const D_BACK = blow([0.06, ANCHOR.crown[1] - 0.03, ANCHOR.crown[2] - 0.1], [0.8, 0.45, -0.25]);

function sweep(from: Aim, to: Aim): Beat["tool"] {
  const outward = blendDir([-from.axis[0], -from.axis[1], -from.axis[2]], [-to.axis[0], -to.axis[1], -to.axis[2]]);
  const mid: Aim = {
    at: [(from.at[0] + to.at[0]) / 2 + outward[0] * BASIN.arc, (from.at[1] + to.at[1]) / 2 + outward[1] * BASIN.arc, (from.at[2] + to.at[2]) / 2 + outward[2] * BASIN.arc],
    axis: blendDir(from.axis, to.axis),
    up: [0, 1, 0],
  };
  return (f, k) => {
    const wob = Math.sin(k * Math.PI * 6) * 0.012;
    const shift = (x: Aim): Aim => ({ ...x, at: [x.at[0], x.at[1] + wob, x.at[2]] });
    const a = onFace(f, DR, shift(from));
    const b = onFace(f, DR, shift(to));
    const c = onFace(f, DR, shift(mid));
    const pos = path3(k, [
      [0, a.grip],
      [0.5, c.grip],
      [1, b.grip],
    ]);
    return k < 0.5 ? mixHold(a, c, span(k, 0, 0.5), pos) : mixHold(c, b, span(k, 0.5, 1), pos);
  };
}

function ruffle(spot: Vec3, amp: number): Beat["free"] {
  return (f, k) => {
    const a = k * Math.PI * 8;
    const p = headAt(f, [spot[0] - 0.03 - Math.abs(Math.cos(a)) * 0.006, spot[1] + Math.sin(a) * amp, spot[2] + Math.cos(a * 0.5) * amp]);
    return { p, w: 1, wrist: [0.6, 0, -0.6], elbow: BASIN.ruffle };
  };
}

const RUFFLE: Vec3[] = [
  [-0.16, ANCHOR.temple[1] + 0.03, ANCHOR.temple[2]],
  [-0.15, ANCHOR.temple[1] + 0.05, ANCHOR.temple[2] + 0.05],
  [-0.16, ANCHOR.temple[1] + 0.02, ANCHOR.temple[2] - 0.05],
];

const DRY_TOOL: Tool = {
  id: "hair_dry",
  prop: "hair_dryer",
  grip: DR,
  side: "L",
  spot: "left",
  reach: 0.55,
  home: HOMES.dryer,
  enter: 3.6,
  exit: 3.5,
  first: D_SIDE,
  elbow: [1, -0.5, -0.35],
  wrist: [0, 0, 0],
  look: {
    lean: [[0, 0.12], [6, 0.12]],
    up: [[0, 0.04], [6, 0.04]],
    side: [[0, 0.1], [1.5, 0.14], [3.0, 0.04], [4.5, -0.02], [6, 0.1]],
  },
  beats: [
    { dur: 1.5, tool: sweep(D_SIDE, D_TOP), free: ruffle(RUFFLE[0], 0.02) },
    { dur: 1.5, tool: sweep(D_TOP, D_FRONT), free: ruffle(RUFFLE[1], 0.02) },
    { dur: 1.5, tool: sweep(D_FRONT, D_BACK), free: ruffle(RUFFLE[2], 0.02) },
    { dur: 1.5, tool: sweep(D_BACK, D_SIDE), free: ruffle(RUFFLE[0], 0.02) },
  ],
  free: (f) => ({ p: near(f, 0.16, 0.12, 0.92), w: 0 }),
};

export const TOOLS: Tool[] = [SHAVE_TOOL, TRIM_TOOL, COMB_TOOL, DRY_TOOL];

export const JAR = {
  mask: { enter: 5, loop: 7, exit: 4 },
  cream: { enter: 4.6, loop: 6, exit: 3.8 },
  enterMarks: [0, 0.14, 0.32, 0.5, 0.66, 0.84, 1],
  exitMarks: [0, 0.16, 0.34, 0.5, 0.7, 0.84, 1],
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
  return carry(GRIPS.palm, near(f, JAR_HELD[0], JAR_HELD[1], JAR_HELD[2]), f.heading, [0, 0, 0]);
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
  const lead = Math.min(0.9, BASIN.travel / d.dur);
  const to = d.at ? point(d, Math.min(1, Math.max(0, (k - lead) / (1 - lead)))) : fingertip(f, top);
  const travel = span(k * d.dur, 0, BASIN.travel);
  const dip = d.at ? 0 : Math.sin(span(k, 0.5, 1) * Math.PI) * 0.03;
  const p = travel < 1 ? mid3(from, to, travel, 0.03) : to;
  const up = raised(p, top[1] + 0.05, top[1] + 0.25);
  arm(f, "R", [p[0], p[1] - dip, p[2]], 1, lerp3([0.5, 0, 0], [0.3, 0, 0.2], up), BASIN.cheek.R);
  const jh = jarHold(f);
  arm(f, "L", jh.grip, 1, [0, 0, 0.3], [1, -0.9, -0.1]);
  f.held = [held(`${m.prop}_jar`, "L", f, jh), setOn(`${m.prop}_lid`, f, lidAt(g), g.yaw)];
  return f;
}

function lidAt(g: Geo): Vec3 {
  return g.m(BASIN.lid);
}

function lifted(h: Hold, up: number): Hold {
  return { at: [h.at[0], h.at[1] + up, h.at[2]], quat: h.quat, grip: [h.grip[0], h.grip[1] + up, h.grip[2]] };
}

function jarFrame(m: JarMove): MoveDef["frame"] {
  return (ctx: Ctx, phase: Phase, t: number, info: Info): Frame => {
    const g = geoOf(ctx);
    const H = HOMES[m.prop](g);
    const q0 = m.prop === "mask" ? Q.mask : Q.jar;
    const spot = along(g.s.pose, g.s.poseLook, BASIN.close - BASIN.back, -BASIN.side);
    const lidH = (f: Frame, at: Vec3 = lidAt(g)) => setOn(`${m.prop}_lid`, f, at, g.yaw);
    const lidGrip = (p: Vec3): Vec3 => [p[0], p[1] + q0.lid + BASIN.lidGrip, p[2]];
    const lidOnJar = (f: Frame): Vec3 => {
      const jh = jarHold(f);
      return [jh.at[0], jh.at[1] + q0.h, jh.at[2]];
    };
    const ready = (f: Frame) => fingertip(f, jarTop(f, m.prop));
    const rest = (f: Frame, side: "L" | "R") => near(f, side === "R" ? 0.15 : -0.15, 0.2, 0.95);
    const holdL = (f: Frame, h: Hold, w = 1) => arm(f, "L", h.grip, w, [0, 0, 0.3], [1, -0.9, -0.1]);
    if (phase === "loop") return jarLoop(m, g, t);
    if (phase === "enter") {
      const q = seg(t / m.enter, JAR.enterMarks);
      if (q.i === 0) return shuffle(at(g, g.s.stand, t), mirror(at(g, spot, t, 0.2), 0.5), q.k);
      if (q.i === 1) {
        const f = mirror(at(g, spot, t, 0.2 + BASIN.bend * span(q.k, 0.2, 1)), 0.5);
        const up = lifted(H, BASIN.above).grip;
        const p = q.k < 0.6 ? mid3(rest(f, "L"), up, q.k / 0.6, 0.03) : mid3(up, H.grip, (q.k - 0.6) / 0.4);
        return arm(f, "L", p, span(q.k, 0, 0.4), [0, 0, 0.3]);
      }
      if (q.i === 2) {
        const f = shuffle(mirror(at(g, spot, t, 0.2 + BASIN.bend * (1 - span(q.k, 0, 0.6))), 0.5), mirror(at(g, g.work, t)), q.k);
        const h = q.k < 0.25 ? toward(H, lifted(H, BASIN.above), q.k / 0.25) : toward(lifted(H, BASIN.above), jarHold(f), (q.k - 0.25) / 0.75, 0.03);
        holdL(f, h);
        f.held = [held(`${m.prop}_jar_closed`, "L", f, h)];
        return f;
      }
      if (q.i === 3) {
        const f = mirror(at(g, g.work, t));
        const jh = jarHold(f);
        holdL(f, jh);
        const twist = Math.sin(span(q.k, 0.55, 1) * Math.PI * 3) * 0.7;
        arm(f, "R", mid3(rest(f, "R"), lidGrip(lidOnJar(f)), span(q.k, 0, 0.55), 0.04), span(q.k, 0, 0.45), [0.3, 0, 0.3 + twist]);
        f.held = [held(`${m.prop}_jar_closed`, "L", f, jh)];
        return f;
      }
      if (q.i === 4) {
        const f = mirror(at(g, g.work, t, BASIN.lidBend * Math.sin(Math.PI * q.k)), 0.5);
        const jh = jarHold(f);
        holdL(f, jh);
        const lp = q.k < 0.7 ? mid3(lidOnJar(f), lidAt(g), q.k / 0.7, 0.08) : lidAt(g);
        const hand = q.k < 0.7 ? lidGrip(lp) : mid3(lidGrip(lidAt(g)), [lidAt(g)[0], lidAt(g)[1] + 0.1, lidAt(g)[2]], (q.k - 0.7) / 0.3);
        arm(f, "R", hand, 1, [0.3, 0, 0.3], BASIN.lidElbow);
        f.held = [held(`${m.prop}_jar`, "L", f, jh), lidH(f, lp)];
        return f;
      }
      const f = jarBody(m, g, t, 0);
      const jh = jarHold(f);
      holdL(f, jh);
      const from: Vec3 = [lidAt(g)[0], lidAt(g)[1] + 0.1, lidAt(g)[2]];
      arm(f, "R", mid3(from, ready(f), q.k, 0.03), 1, [0.7 * q.k, 0, 0]);
      f.held = [held(`${m.prop}_jar`, "L", f, jh), lidH(f)];
      return f;
    }
    if (info.cut) return cutAway(g, t, t / m.exit);
    const q = seg(t / m.exit, JAR.exitMarks);
    if (q.i === 0) {
      const f = jarBody(m, g, t, m.loop);
      const jh = jarHold(f);
      holdL(f, jh);
      arm(f, "R", mid3(ready(f), lidGrip(lidAt(g)), q.k, 0.05), 1, [0.7 * (1 - q.k), 0, 0]);
      f.held = [held(`${m.prop}_jar`, "L", f, jh), lidH(f)];
      return f;
    }
    if (q.i === 1) {
      const f = mirror(at(g, g.work, t, BASIN.lidBend * Math.sin(Math.PI * q.k)), 0.5);
      const jh = jarHold(f);
      holdL(f, jh);
      const lp = mid3(lidAt(g), lidOnJar(f), q.k, 0.08);
      arm(f, "R", lidGrip(lp), 1, [0.3, 0, 0.3], BASIN.lidElbow);
      f.held = [held(`${m.prop}_jar`, "L", f, jh), lidH(f, lp)];
      return f;
    }
    if (q.i === 2) {
      const f = mirror(at(g, g.work, t));
      const jh = jarHold(f);
      holdL(f, jh);
      const twist = -Math.sin(span(q.k, 0, 0.45) * Math.PI * 3) * 0.7;
      arm(f, "R", mid3(lidGrip(lidOnJar(f)), rest(f, "R"), span(q.k, 0.45, 1), 0.04), 1 - span(q.k, 0.55, 1), [0.3, 0, 0.3 + twist]);
      f.held = [held(`${m.prop}_jar_closed`, "L", f, jh)];
      return f;
    }
    if (q.i === 3) {
      const f = shuffle(mirror(at(g, g.work, t)), mirror(at(g, spot, t, 0.2 + BASIN.bend * span(q.k, 0.4, 1)), 0.5), q.k);
      const h = q.k < 0.75 ? toward(jarHold(f), lifted(H, BASIN.above), q.k / 0.75, 0.03) : toward(lifted(H, BASIN.above), H, (q.k - 0.75) / 0.25);
      holdL(f, h);
      f.held = [held(`${m.prop}_jar_closed`, "L", f, h)];
      return f;
    }
    if (q.i === 4) {
      const f = mirror(at(g, spot, t, 0.2 + BASIN.bend * (1 - span(q.k, 0, 0.7))), 0.5);
      const up = lifted(H, BASIN.above).grip;
      const p = q.k < 0.4 ? mid3(H.grip, up, q.k / 0.4) : mid3(up, rest(f, "L"), (q.k - 0.4) / 0.6, 0.02);
      return arm(f, "L", p, 1 - span(q.k, 0.4, 1), [0, 0, 0.3]);
    }
    return shuffle(at(g, spot, t, 0.2), at(g, g.s.stand, t), q.k);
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
    { dur: 1.0, at: [0.05, ANCHOR.chin[1] + 0.045, ANCHOR.chin[2] - 0.01], rub: 1.5 },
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
    { dur: 0.7, at: [0.05, ANCHOR.chin[1] + 0.045, ANCHOR.chin[2] - 0.01] },
    { dur: 0.7, at: [ANCHOR.cheekR[0] + 0.01, ANCHOR.cheekR[1], ANCHOR.cheekR[2] + 0.02] },
    { dur: 0.7, at: [ANCHOR.cheekL[0] - 0.01, ANCHOR.cheekL[1], ANCHOR.cheekL[2] + 0.02] },
    { dur: 0.6, at: [0, ANCHOR.chin[1] + 0.02, ANCHOR.chin[2] + 0.01] },
    { dur: 1.0, at: [ANCHOR.cheekR[0] + 0.01, ANCHOR.cheekR[1] + 0.01, ANCHOR.cheekR[2] + 0.02], rub: 3 },
    { dur: 1.0, at: [ANCHOR.cheekL[0] - 0.01, ANCHOR.cheekL[1] + 0.01, ANCHOR.cheekL[2] + 0.02], rub: 3 },
    { dur: 0.8, at: null },
  ],
};

export const JARS: JarMove[] = [MASK_MOVE, CREAM_MOVE];

function jarAway(m: JarMove, st: FxState): boolean {
  const E = JAR.enterMarks;
  const X = JAR.exitMarks;
  if (st.phase === "enter") return st.t >= m.enter * E[2] + BASIN.fade;
  if (st.phase === "exit") return !st.cut && st.t < m.exit * X[4] - BASIN.fade;
  return st.phase === "loop";
}

const allowHands = { body: /^hand\./, part: /^(vanity\.(counter|groom|soap|pump|basin|cup|brush|paste)|tap\.|prop\.)/ };

export const BASIN_MOVES: MoveDef[] = [
  { id: "face_wash", group: "idle_time", item: "washbasin", held: null, enter: FACE_WASH.enter, loop: FACE_WASH.loop, exit: FACE_WASH.exit, facing: "pose", allow: [allowHands], frame: faceWashFrame },
  ...TOOLS.map(
    (tool): MoveDef => ({ id: tool.id, group: "idle_time", item: "washbasin", held: tool.prop, enter: tool.enter, loop: loopLength(tool), exit: tool.exit, facing: "pose", allow: [allowHands], frame: fadeHeld(toolFrame(tool)) }),
  ),
  ...JARS.map((m): MoveDef => ({ id: m.id, group: "idle_time", item: "washbasin", held: `${m.prop}_jar`, enter: m.enter, loop: m.loop, exit: m.exit, facing: "pose", allow: [allowHands], frame: fadeHeld(jarFrame(m)) })),
];

const TOOL_PART: Record<string, string> = { shave: "razor", beard_trim: "trimmer", hair_comb: "comb", hair_dry: "dryer" };

export const RINSE = { from: 2.3, to: 3.4 };

export function basinWater(st: Pick<FxState, "move" | "phase" | "t" | "cut">): boolean {
  const on = st.move === "face_wash" && st.phase !== "idle";
  const k = st.phase === "enter" ? st.t / FACE_WASH.enter : st.phase === "exit" ? st.t / FACE_WASH.exit : 0;
  const rinsing = st.move === "shave" && st.phase === "loop" && st.t > RINSE.from && st.t < RINSE.to;
  return rinsing || (on && ((st.phase === "enter" && k > FACE_WASH.marks[1]) || st.phase === "loop" || (st.phase === "exit" && k < FACE_WASH.exitMarks[1] * 0.8 && !st.cut)));
}

export function basinFx(live: Live) {
  const stream = new THREE.Mesh(Facet.cylinder(0.005, 0.009, 0.16, 8), fxMat("#8fd0ea", 0.6, 0.55));
  stream.name = "fx.water.care";
  stream.position.set(0, TOP + 0.19, -0.06);
  stream.rotation.x = BASIN.pour;
  live.overlay.add(stream);
  const parts = new Map<string, THREE.Object3D[]>();
  for (const n of [...Object.values(TOOL_PART), "cream", "creamlid", "mask", "masklid", "foam"]) parts.set(n, named(live, `vanity.groom.${n}`));
  const show = (n: string, v: boolean) => {
    for (const o of parts.get(n) ?? []) o.visible = v;
  };
  return (st: FxState) => {
    stream.visible = basinWater(st);
    for (const [id, n] of Object.entries(TOOL_PART)) {
      const tool = TOOLS.find((x) => x.id === id)!;
      show(n, !(st.move === id && st.phase !== "idle" && homeAway(tool, st)));
    }
    const foamT = st.t;
    const foamOut = st.move === "shave" && st.phase === "enter" && foamT >= FOAM.dur * FOAM.marks[2] + BASIN.fade && foamT < FOAM.dur * FOAM.marks[4] - BASIN.fade;
    show("foam", !foamOut);
    for (const m of JARS) {
      const busy = st.move === m.id && st.phase !== "idle";
      show(m.prop, !(busy && jarAway(m, st)));
      show(`${m.prop}lid`, !(busy && jarAway(m, st)));
    }
  };
}

