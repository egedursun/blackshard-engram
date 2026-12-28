import { headingOf, rightOf, type Point } from "../../../layout";
import { blend as blendFrames, toRoot, type Frame } from "../../frame";
import { ANKLE } from "../../ik";
import { smooth } from "../../sequence";
import { nudge, STANCE } from "../../stance";
import { GAIT_IK, trapezoid, trapezoidSpeed } from "../../gait";
import { clamp01, pathOf, standing, walkAlong, WALK } from "../kit";
import { ease, upright } from "./common";

export const STAIR = { stride: 0.72, lift: 0.08, clear: 0.07, peak: 1.5, land: 0.85, rise: 0.1, raise: 1.15, drop: 0.06, ramp: 0.35, reach: 0.6, fade: 0.45, near: 0.15 };

export type Plant = { x: number; y: number; h: number };
export type Feet = { L: Plant; R: Plant };
export type Stride = { side: "L" | "R"; to: Plant; over?: number };
export type Leg = { dur: number; frame: (k: number, t: number) => Frame; kind?: "walk" | "climb" | "turn"; strides?: Stride[]; start?: Feet; metres?: number; slow?: number };

export const STRIDE = { ramp: GAIT_IK.ramp, min: 0.2 };

export function strideSeconds(metres: number, speed: number): number {
  if (metres <= 1e-6) return 0;
  const ramp = STRIDE.ramp;
  const seconds = metres < speed * ramp ? 2 * Math.sqrt((metres * ramp) / speed) : metres / speed + ramp;
  return Math.max(Math.ceil(seconds * 1000 - 1e-6), STRIDE.min * 1000) / 1000;
}

export function slowed(speed: number, slow: number): number {
  return Math.round((speed * 1000) / slow) / 1000;
}

export type Gait = { speed?: number; pace?: Pace; stride?: number };

export function walkLeg(points: Point[], from: number, to: number, y = 0, slow = 1, after?: (f: Frame, t: number) => Frame, speed: number = WALK): Leg {
  const path = pathOf(points);
  const seconds = strideSeconds(Math.round(path.length * 1000) / 1000, slowed(speed, slow));
  const profile = trapezoidSpeed(seconds, path.length);
  return {
    dur: seconds,
    kind: "walk",
    metres: path.length,
    slow,
    frame: (k, t) => {
      const f = walkAlong(path, path.length * trapezoid(clamp01(k), seconds, path.length), t, to, from, undefined, undefined, profile);
      f.rootY = y;
      return after ? after(f, t) : f;
    },
  };
}

export function plantAt(p: Point, heading: number, side: "L" | "R", h: number): Plant {
  const r = rightOf(heading);
  const k = side === "L" ? -STANCE.footX : STANCE.footX;
  return { x: p.x + r.x * k, y: p.y + r.y * k, h };
}

export function feetAt(p: Point, heading: number, h: number): Feet {
  return { L: plantAt(p, heading, "L", h), R: plantAt(p, heading, "R", h) };
}

export function stairs(path: { p: Point; h: number; over?: number }[], heading: number, first: "L" | "R" = "R", base: { L: number; R: number } | number = 0): Stride[] {
  const out: Stride[] = [];
  const h = typeof base === "number" ? { L: base, R: base } : { ...base };
  const at = { L: -1, R: -1 };
  const crossed = (from: number, to: number) => {
    let top = -Infinity;
    for (let k = Math.min(from, to) + 1; k < Math.max(from, to); k++) top = Math.max(top, path[k].h);
    return top;
  };
  const go = (side: "L" | "R", i: number) => {
    const r = path[i];
    out.push({ side, to: plantAt(r.p, heading, side, r.h), over: Math.max(r.over ?? -Infinity, crossed(at[side], i)) });
    h[side] = r.h;
    at[side] = i;
  };
  let side = first;
  for (let i = 0; i < path.length; i++) {
    if (Math.abs(path[i].h - h[side]) > STAIR.reach && i > 0 && at[side] !== i - 1) {
      go(side, i - 1);
      side = side === "L" ? "R" : "L";
    }
    go(side, i);
    side = side === "L" ? "R" : "L";
  }
  go(side, path.length - 1);
  return out;
}

function footAt(f: Frame, p: Plant, rootY: number, s: "L" | "R"): void {
  f.feet[s] = { p: toRoot(f, [p.x, ANKLE + p.h - rootY, p.y]), knee: s === "L" ? [0.12, 0, 1] : [-0.12, 0, 1] };
}

export function feetAfter(start: Feet, strides: Stride[], n: number): Feet {
  const f: Feet = { L: start.L, R: start.R };
  for (let i = 0; i < n; i++) f[strides[i].side] = strides[i].to;
  return f;
}

export function climbFrame(start: Feet, strides: Stride[], heading: number, t: number, q: number): Frame {
  const n = strides.length;
  const x = clamp01(q) * n;
  const j = Math.min(n - 1, Math.floor(x));
  const u = Math.min(1, x - j);
  const before = feetAfter(start, strides, j);
  const st = strides[j];
  const after: Feet = { ...before, [st.side]: st.to };
  const uf = Math.min(1, u / STAIR.land);
  const k = smooth(uf);
  const from = before[st.side];
  const up = st.to.h >= from.h;
  const kw = up ? smooth(clamp01((u - STAIR.rise) / (1 - STAIR.rise))) : smooth(clamp01((u - 0.45) / 0.55));
  const rootB = Math.min(before.L.h, before.R.h);
  const rootA = Math.min(after.L.h, after.R.h);
  const rootY = rootB + (rootA - rootB) * kw;
  const mb = { x: (before.L.x + before.R.x) / 2, y: (before.L.y + before.R.y) / 2 };
  const ma = { x: (after.L.x + after.R.x) / 2, y: (after.L.y + after.R.y) / 2 };
  const f = standing(mb.x + (ma.x - mb.x) * kw, mb.y + (ma.y - mb.y) * kw, heading, t);
  f.rootY = rootY;
  const other = st.side === "L" ? "R" : "L";
  footAt(f, before[other], rootY, other);
  const qh = up ? smooth(Math.min(1, uf * STAIR.raise)) : smooth(clamp01((uf - 0.4) / 0.6));
  const base = from.h + (st.to.h - from.h) * qh;
  const top = Math.max(Math.max(from.h, st.to.h) + STAIR.lift, (st.over ?? -Infinity) + STAIR.clear);
  const h = base + Math.max(0, top - base) * Math.sin(Math.PI * uf);
  const ramp = smooth(Math.min(1, x / STAIR.ramp)) * smooth(Math.min(1, (n - x) / STAIR.ramp));
  f.body.hips = [f.body.hips[0], f.body.hips[1] - STAIR.drop * ramp, f.body.hips[2]];
  footAt(f, { x: from.x + (st.to.x - from.x) * k, y: from.y + (st.to.y - from.y) * k, h }, rootY, st.side);
  nudge(f.body, "spine", 0.06 * Math.sin(Math.PI * uf));
  return f;
}

export function climbLeg(start: Feet, strides: Stride[], heading: number, after?: (f: Frame, t: number, q: number) => Frame, stride: number = STAIR.stride): Leg {
  return {
    dur: strides.length * stride,
    kind: "climb",
    strides,
    start,
    frame: (k, t) => {
      const f = climbFrame(start, strides, heading, t, k);
      return after ? after(f, t, k) : f;
    },
  };
}

export type Walks = [number, number][];

export function walksOf(legs: Leg[]): Walks {
  return legs.filter((l) => l.kind === "walk" && (l.metres ?? 0) > 1e-6).map((l) => [Math.round(l.metres! * 1000) / 1000, l.slow ?? 1]);
}

export function legsTotal(legs: Leg[]): number {
  return legs.reduce((a, l) => a + l.dur, 0);
}

export function runLegs(legs: Leg[], t: number): Frame {
  let at = 0;
  for (let i = 0; i < legs.length; i++) {
    const l = legs[i];
    if (t < at + l.dur || i === legs.length - 1) {
      const f = l.frame(clamp01((t - at) / Math.max(1e-6, l.dur)), t);
      const fade = Math.min(STAIR.fade, l.dur / 2);
      if (i === 0 || t - at >= fade || l.kind === "turn") return f;
      return blendFrames(legs[i - 1].frame(1, t), f, smooth(clamp01((t - at) / fade)));
    }
    at += l.dur;
  }
  throw new Error("no legs");
}

export type Node = { p: Point; h: number; step?: boolean; over?: number };

export type Span = Leg & { a: number; b: number };

export function reversed(nodes: Node[]): Node[] {
  const n = nodes.length;
  return nodes.map((_, j) => {
    const at = nodes[n - 1 - j];
    const edge = j === 0 ? undefined : nodes[n - j];
    return { p: at.p, h: at.h, step: edge?.step, over: edge?.over };
  });
}

export type Pace = (h: number) => number;

export function pathLegs(nodes: Node[], start: number, heading: number, after?: (f: Frame, t: number) => Frame, gait: Gait = {}, first: "L" | "R" = "R"): Span[] {
  const stride = gait.stride ?? STAIR.stride;
  const legs: Span[] = [];
  let i = 1;
  let from = start;
  while (i < nodes.length) {
    const a = i - 1;
    if (nodes[i].step) {
      while (i < nodes.length && nodes[i].step) i++;
      const base = nodes[a];
      const rungs = nodes.slice(a + 1, i);
      const leg = climbLeg(feetAt(base.p, heading, base.h), stairs(rungs, heading, first, base.h), heading, after, stride);
      legs.push({ ...leg, a, b: i - 1 });
    } else {
      while (i < nodes.length && !nodes[i].step) i++;
      const pts = nodes.slice(a, i).map((q) => q.p);
      legs.push({ ...walkLeg(pts, from, heading, nodes[a].h, gait.pace?.(nodes[a].h) ?? 1, after, gait.speed), a, b: i - 1 });
    }
    from = heading;
  }
  return legs;
}

export type Where = { leg: number; k: number; node: number; p: Point; h: number; feet?: Feet; lead?: "L" | "R" };

export function whereAt(nodes: Node[], legs: Span[], t: number): Where {
  let at = 0;
  let i = 0;
  while (i < legs.length - 1 && t >= at + legs[i].dur) at += legs[i++].dur;
  const l = legs[i];
  const k = clamp01((t - at) / Math.max(1e-6, l.dur));
  if (l.kind === "climb") {
    const done = Math.min(l.strides!.length, Math.floor(k * l.strides!.length));
    const feet = feetAfter(l.start!, l.strides!, done);
    const node = Math.min(l.b, l.a + done);
    return { leg: i, k, node, p: nodes[node].p, h: nodes[node].h, feet: done > 0 ? feet : undefined, lead: done > 0 ? l.strides![done - 1].side : undefined };
  }
  const here = l.frame(k, 0);
  const p = { x: here.x, y: here.y };
  const pts = nodes.slice(l.a, l.b + 1).map((q) => q.p);
  const gone = pathOf(pts).length * smooth(k);
  let run = 0;
  let node = l.a;
  for (let j = 1; j < pts.length; j++) {
    run += Math.hypot(pts[j].x - pts[j - 1].x, pts[j].y - pts[j - 1].y);
    if (run <= gone + 1e-6) node = l.a + j;
  }
  return { leg: i, k, node, p, h: nodes[l.a].h };
}

export function backLegs(nodes: Node[], w: Where, facing: number, out: number, turn: number, from: Frame | null, after?: (f: Frame, t: number) => Frame, gait: Gait = {}): Leg[] {
  const stride = gait.stride ?? STAIR.stride;
  const fin = (f: Frame, t: number) => (after ? after(f, t) : f);
  const back = reversed(nodes.slice(0, w.node + 1));
  if (w.feet && w.lead) {
    let j = 1;
    while (j < back.length && back[j].step) j++;
    const rungs = back.slice(1, j);
    const at = back[j - 1];
    return [
      climbLeg(w.feet, stairs(rungs, facing, w.lead, { L: w.feet.L.h, R: w.feet.R.h }), facing, after, stride),
      { dur: turn, kind: "turn", frame: (q, t) => fin(ease(upright(at.p, facing, t, at.h), upright(at.p, out, t, at.h), q), t) },
      ...pathLegs(back.slice(j - 1), out, out, after, gait),
    ];
  }
  const here: Node = { p: w.p, h: w.h };
  const near = Math.hypot(back[0].p.x - here.p.x, back[0].p.y - here.p.y) < STAIR.near;
  const rest = [here, ...back.slice(near ? 1 : 0)];
  const go = rest.length > 1 && !rest[1].step ? headingOf(rest[1].p.x - here.p.x, rest[1].p.y - here.p.y) : out;
  const legs: Leg[] = [{ dur: turn, frame: (q, t) => ease(from ?? fin(upright(here.p, facing, t, here.h), t), fin(upright(here.p, go, t, here.h), t), q) }];
  if (rest.length > 1) legs.push(...pathLegs(rest, go, out, after, gait));
  return legs;
}
