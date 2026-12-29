import type { Vec3 } from "../../../character/pose";
import { CINEMA, rowOfSeat } from "../../../items/cinema/dims";
import { screenSurface } from "../../../items/cinema";
import { forwardOf, headingOf, rightOf, type Point } from "../../../layout";
import { toRoot, type Frame } from "../../frame";
import { ANKLE } from "../../ik";
import { smooth } from "../../sequence";
import { nudge } from "../../stance";
import { copiesOf } from "../../spots";
import { bump, clamp01, easedWalk, pathOf, standing, stepBetween, type Seat } from "../kit";
import { sitDown, standUp } from "../salon/common";
import type { Ctx, Info, MoveDef, Phase, Spot } from "../types";

export const WATCH = {
  enter: 9.5,
  loop: 8.0,
  exit: 8.0,
  step: { up: 0.55, down: 0.5, lift: 0.09, front: 1.6, late: 0.4 },
  gap: 0.36,
  laneIn: 0.18,
  walk: { base: 0.5, per: 0.95 },
  sit: 2.4,
  rise: 2.0,
  turn: 1.2,
  front: 0.41,
  spread: 0.105,
  lean: 0.06,
  scan: { look: 0.55, sweep: 0.9 },
  react: { at: [2.2, 5.6] as [number, number], lean: 0.05, nod: 0.05 },
  blend: 0.04,
};

type Plant = { x: number; y: number; h: number };
type Feet = { L: Plant; R: Plant };
type Step = { side: "L" | "R"; to: Plant };

export type Way = {
  stand: Point;
  dir: number;
  laneX: number;
  lift: number;
  along: number;
  back: number;
  laneY: number;
  seatY: number;
  seat: Seat;
  climb: Plant[];
  start: Feet;
};

function side(p: Point, heading: number, s: "L" | "R", h: number): Plant {
  const r = rightOf(heading);
  const k = s === "L" ? -WATCH.spread : WATCH.spread;
  return { x: p.x + r.x * k, y: p.y + r.y * k, h };
}

export function wayOf(s: Spot, from?: Point): Way {
  const T = CINEMA.tier;
  const row = rowOfSeat(s.place.d);
  const near = (p: Point) => (from ? Math.hypot(from.x - p.x, from.y - p.y) : 0);
  const stand = s.alt && from && near(s.alt.stand) < near(s.stand) ? s.alt.stand : s.stand;
  const dir = Math.sign(s.pose.y - stand.y) || 1;
  const along = headingOf(0, dir);
  const back = headingOf(0, -dir);
  const edge = stand.y + dir * WATCH.gap;
  const laneY = edge + dir * (T.run * row.steps + WATCH.laneIn);
  const climb: Plant[] = [];
  for (let i = 0; i < row.steps; i++) climb.push({ x: stand.x, y: edge + dir * T.run * (i + 0.5), h: T.rise * (i + 1) });
  climb.push({ x: stand.x, y: laneY, h: row.lift }, { x: stand.x, y: laneY, h: row.lift });
  const start = { L: side(stand, along, "L", 0), R: side(stand, along, "R", 0) };
  return {
    stand,
    dir,
    laneX: stand.x,
    lift: row.lift,
    along,
    back,
    laneY,
    seatY: s.pose.y,
    seat: { x: s.pose.x, y: s.pose.y, heading: s.poseLook, height: CINEMA.seat.height },
    climb,
    start,
  };
}

function stepsOf(w: Way, heading = w.along): Step[] {
  return w.climb.map((p, i) => {
    const s: "L" | "R" = i % 2 === 0 ? "R" : "L";
    return { side: s, to: side({ x: p.x, y: p.y }, heading, s, p.h) };
  });
}

function footing(w: Way, heading: number): Feet {
  return { L: side(w.stand, heading, "L", 0), R: side(w.stand, heading, "R", 0) };
}

function descent(start: Feet, up: Step[], from: number, ground: Feet): { start: Feet; steps: Step[] } {
  const steps: Step[] = [];
  for (let i = from - 1; i >= 0; i--) {
    const below = up.slice(0, i).reverse().find((x) => x.side === up[i].side);
    steps.push({ side: up[i].side, to: below?.to ?? ground[up[i].side] });
  }
  return { start, steps };
}

function lerpP(a: Plant, b: Plant, k: number): Plant {
  return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, h: a.h + (b.h - a.h) * k };
}

function footAt(f: Frame, p: Plant, h: number, rootY: number, s: "L" | "R"): void {
  f.feet[s] = { p: toRoot(f, [p.x, ANKLE + h - rootY, p.y]), knee: s === "L" ? [0.12, 0, 1] : [-0.12, 0, 1] };
}

function walkFeet(start: Feet, steps: Step[], heading: number, t: number, q: number): Frame {
  const S = WATCH.step;
  const n = steps.length;
  const x = clamp01(q) * n;
  const j = Math.min(n - 1, Math.floor(x));
  const u = Math.min(1, x - j);
  const before: Feet = { L: start.L, R: start.R };
  for (let i = 0; i < j; i++) before[steps[i].side] = steps[i].to;
  const st = steps[j];
  const after: Feet = { ...before, [st.side]: st.to };
  const k = smooth(u);
  const minB = Math.min(before.L.h, before.R.h);
  const minA = Math.min(after.L.h, after.R.h);
  const rootY = minB + (minA - minB) * k;
  const mb = { x: (before.L.x + before.R.x) / 2, y: (before.L.y + before.R.y) / 2 };
  const ma = { x: (after.L.x + after.R.x) / 2, y: (after.L.y + after.R.y) / 2 };
  const f = standing(mb.x + (ma.x - mb.x) * k, mb.y + (ma.y - mb.y) * k, heading, t);
  f.rootY = rootY;
  const other = st.side === "L" ? "R" : "L";
  footAt(f, before[other], before[other].h, rootY, other);
  const from = before[st.side];
  const up = st.to.h >= from.h;
  const qh = up ? smooth(Math.min(1, u * S.front)) : smooth(clamp01((u - S.late) / (1 - S.late)));
  footAt(f, lerpP(from, st.to, k), from.h + (st.to.h - from.h) * qh + S.lift * Math.sin(Math.PI * u), rootY, st.side);
  nudge(f.body, "spine", WATCH.lean * Math.sin(Math.PI * u));
  return f;
}

function reverse(w: Way): { start: Feet; steps: Step[] } {
  const ground = footing(w, w.back);
  const up = stepsOf(w, w.back);
  const states: Feet[] = [{ ...ground }];
  for (const st of up) states.push({ ...states[states.length - 1], [st.side]: st.to });
  return descent(states[states.length - 1], up, up.length, ground);
}

function lifted(f: Frame, y: number): Frame {
  f.rootY = y;
  return f;
}

function screenAt(f: Frame): Vec3 {
  const scr = copiesOf("cinema_screen")[0];
  const S = screenSurface();
  const p = scr.model(0, S.y, S.z);
  return [p[0], p[1] - (f.rootY ?? 0), p[2]];
}

function laneDist(w: Way): number {
  return Math.abs(w.seatY - w.laneY);
}

function times(w: Way): { climb: number; walk: number; scan: number; down: number } {
  const n = stepsOf(w).length;
  const climb = n * WATCH.step.up;
  const walk = WATCH.walk.base + laneDist(w) * WATCH.walk.per;
  const scan = Math.max(0.3, WATCH.enter - climb - walk - WATCH.sit);
  return { climb, walk, scan, down: n * WATCH.step.down };
}

function laneWalk(w: Way, from: number, to: number, heading: number, k: number, seconds: number, t: number): Frame {
  const path = pathOf([
    { x: w.laneX, y: from },
    { x: w.laneX, y: to },
  ]);
  return lifted(easedWalk(path, k, seconds, t, heading), w.lift);
}

function scanning(w: Way, t: number, k: number): Frame {
  const f = standing(w.stand.x, w.stand.y, w.along, t);
  const scr = copiesOf("cinema_screen")[0];
  const S = screenSurface();
  const p = scr.model(0, S.y, S.z);
  const row: Vec3 = [w.laneX + forwardOf(w.along).x * 2, 0.9, w.seatY];
  const sweep = bump(k, 0.05, 0.95, 0.3);
  const target: Vec3 = [p[0] + (row[0] - p[0]) * (0.5 - 0.5 * Math.cos(k * Math.PI * 2 * WATCH.scan.sweep)), p[1] * (1 - sweep * 0.4) + row[1] * sweep * 0.4, p[2] + (row[2] - p[2]) * sweep];
  f.look = { p: target, w: WATCH.scan.look * sweep };
  return f;
}

export function watching(w: Way, t: number): Frame {
  const R = WATCH.react;
  const f = lifted(sittingAt(w, t), w.lift);
  const k = bump(t % WATCH.loop, R.at[0], R.at[1], 1.2);
  nudge(f.body, "spine", R.lean * k);
  nudge(f.body, "head", -R.nod * k + 0.02 * Math.sin(t * 0.7));
  f.look = { p: screenAt(f), w: 0.9 };
  return f;
}

function sittingAt(w: Way, t: number): Frame {
  return sitDown(standing(w.laneX, w.seatY, w.along, t), w.seat, 1, t, WATCH.front);
}

function sitting(w: Way, k: number, t: number): Frame {
  const f = lifted(sitDown(lifted(standing(w.laneX, w.seatY, w.along, t), w.lift), w.seat, k, t, WATCH.front), w.lift);
  f.look = { p: screenAt(f), w: 0.6 * smooth(k) };
  return f;
}

function rising(w: Way, k: number, t: number): Frame {
  const f = lifted(standUp(lifted(standing(w.laneX, w.seatY, w.back, t), w.lift), w.seat, k, t, WATCH.front), w.lift);
  f.look = { p: screenAt(f), w: 0.6 * (1 - smooth(k)) };
  return f;
}

export function enterFrame(w: Way, t: number): Frame {
  const T = times(w);
  if (t < T.scan) return scanning(w, t, t / T.scan);
  const a = T.scan;
  if (t < a + T.climb) return walkFeet(w.start, stepsOf(w), w.along, t, (t - a) / T.climb);
  const b = a + T.climb;
  if (t < b + T.walk) return laneWalk(w, w.laneY, w.seatY, w.along, (t - b) / T.walk, T.walk, t);
  return sitting(w, clamp01((t - b - T.walk) / WATCH.sit), t);
}

type Out = { seated: boolean; laneY: number | null; feet: { start: Feet; steps: Step[] } | null; sitK: number };

function stateAt(w: Way, st: Info["stopped"]): Out {
  if (!st || st.phase !== "enter") return { seated: true, laneY: w.seatY, feet: null, sitK: 1 };
  const T = times(w);
  const t = st.t;
  if (t < T.scan) return { seated: false, laneY: null, feet: null, sitK: 0 };
  const up = stepsOf(w);
  if (t < T.scan + T.climb) {
    const x = ((t - T.scan) / T.climb) * up.length;
    const j = Math.floor(x);
    const states: Feet[] = [{ ...w.start }];
    for (const s of up) states.push({ ...states[states.length - 1], [s.side]: s.to });
    // A step cut in its first half is taken back, in its second half finished, so the way down starts from the
    // nearer footing and the body never lurches a whole step at the cut.
    const done = Math.min(up.length, x - j < 0.5 ? j : j + 1);
    return { seated: false, laneY: null, feet: descent(states[done], stepsOf(w, w.back), done, footing(w, w.back)), sitK: 0 };
  }
  if (t < T.scan + T.climb + T.walk) {
    const q = smooth((t - T.scan - T.climb) / T.walk);
    return { seated: false, laneY: w.laneY + (w.seatY - w.laneY) * q, feet: null, sitK: 0 };
  }
  return { seated: true, laneY: w.seatY, feet: null, sitK: clamp01((t - T.scan - T.climb - T.walk) / WATCH.sit) };
}

export function exitFrame(w: Way, t: number, info: Info): Frame {
  const st = stateAt(w, info.cut ? info.stopped : null);
  let at = 0;
  if (st.seated) {
    const rise = WATCH.rise * Math.max(0.35, st.sitK);
    if (t < rise) return rising(w, 1 - (1 - t / rise) * st.sitK, t);
    at = rise;
  }
  if (st.laneY !== null) {
    const dist = Math.abs(st.laneY - w.laneY);
    const walk = WATCH.walk.base + dist * WATCH.walk.per;
    if (t < at + walk) return laneWalk(w, st.laneY, w.laneY, w.back, (t - at) / walk, walk, t);
    at += walk;
  }
  const down = st.feet ?? (st.laneY !== null ? reverse(w) : null);
  if (down && down.steps.length) {
    const dt = down.steps.length * WATCH.step.down;
    const heading = w.back;
    if (t < at + dt) return walkFeet(down.start, down.steps, heading, t, (t - at) / dt);
    at += dt;
  }
  const end = standing(w.stand.x, w.stand.y, w.back, t);
  if (st.seated || st.laneY !== null || st.feet) return end;
  return stepBetween(standing(w.stand.x, w.stand.y, w.along, t), end, clamp01((t - at) / WATCH.turn));
}

function frameOf(ctx: Ctx, phase: Phase, t: number, info: Info): Frame {
  const s = ctx.spot!;
  const w = wayOf(s, ctx.robot ? { x: ctx.origin.x, y: ctx.origin.y } : undefined);
  if (phase === "loop") return watching(w, t);
  if (phase === "enter") return enterFrame(w, t);
  return exitFrame(w, t, info);
}

export const WATCH_IDS = ["film", "series", "documentary"] as const;

export const ROBOT_WATCH = "cinema.robot";

function watchMove(id: string, robot: boolean): MoveDef {
  return {
    id,
    group: robot ? "robot" : "idle_time",
    item: "cinema_seat",
    held: null,
    enter: WATCH.enter,
    loop: WATCH.loop,
    exit: WATCH.exit,
    facing: "free",
    walkOut: true,
    exitBlend: WATCH.blend,
    face: 1,
    allow: [
      { body: /^(hips|thigh\.[LR]|spine|chest)$/, part: /^cinema\.seat\.(cushion|back|pan|shell)$/ },
      { body: /^(forearm|hand)\.[LR]$/, part: /^cinema\.seat\.arm$/ },
      { body: /^(foot|shin)\.[LR]$/, part: /^cinema\.tier\.(core|step|side)$/ },
    ],
    frame: frameOf,
  };
}

export const WATCH_MOVES: MoveDef[] = [...WATCH_IDS.map((id) => watchMove(id, false)), watchMove(ROBOT_WATCH, true)];

