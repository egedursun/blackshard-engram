import type { Point } from "../../../layout";
import type { Origin } from "../types";
import { BOWL_HOUSE, prepSeconds, rollEnd, wallOf, type Geo, type Plan, type Roll } from "./plan";

const H = BOWL_HOUSE;

export type Look = "pins" | "ball" | "lane";

export type Seg =
  | { kind: "stand"; t0: number; t1: number; at: Origin; ball: boolean; look: Look }
  | { kind: "seat"; t0: number; t1: number }
  | { kind: "rise"; t0: number; t1: number }
  | { kind: "sit"; t0: number; t1: number }
  | { kind: "walk"; t0: number; t1: number; path: Point[]; from: Origin; to: Origin; ball: boolean }
  | { kind: "pick"; t0: number; t1: number; put: boolean }
  | { kind: "ready"; t0: number; t1: number; at: Origin }
  | { kind: "approach"; t0: number; t1: number; from: Origin; to: Origin }
  | { kind: "follow"; t0: number; t1: number; at: Origin; from: Origin };

export type Release = { roll: Roll; at: number };

export type BallSpan = { from: number; to: number; where: "held" | "lane" | "gone" | "return"; roll?: Roll; release?: number };

export type Script = { segs: Seg[]; releases: Release[]; ball: BallSpan[] };

export const PIVOT = 0.35;

function turnGap(a: number, b: number): number {
  return Math.abs(Math.atan2(Math.sin(b - a), Math.cos(b - a)));
}

export function pathLength(path: Point[]): number {
  return path.slice(1).reduce((a, q, i) => a + Math.hypot(q.x - path[i].x, q.y - path[i].y), 0);
}

export function walkTime(from: Origin, to: Origin, path: Point[] = [from, to]): number {
  const d = pathLength(path);
  if (d < 0.02) return Math.max(0.3, (turnGap(from.heading, to.heading) / Math.PI) * 0.9);
  return PIVOT * 2 + d / H.walk;
}

export function ballSeconds(r: Roll): number {
  return wallOf(r.ballFrames / r.fps, r.pinsFrom);
}

export function scriptOf(plan: Plan, g: Geo, ls: number): Script {
  const segs: Seg[] = [];
  const releases: Release[] = [];
  const ball: BallSpan[] = [];
  let t = ls;
  let st: "stand" | "seat" | "ready" | "foul" = "stand";
  let at: Origin = g.stand;
  let held = false;
  let back = -Infinity;
  const add = (s: Seg) => {
    if (s.t1 > s.t0 + 1e-6) segs.push(s);
    t = Math.max(t, s.t1);
  };
  const idle = (until: number, look: Look = "lane") => {
    if (until <= t) return;
    if (st === "seat") add({ kind: "seat", t0: t, t1: until });
    else if (st === "ready") add({ kind: "ready", t0: t, t1: until, at });
    else add({ kind: "stand", t0: t, t1: until, at, ball: held, look });
  };
  const walk = (to: Origin) => {
    const cross = (at.x - g.edge) * (to.x - g.edge) < 0;
    const path = cross ? [at, g.aisle, to] : [at, to];
    const s = walkTime(at, to, path);
    add({ kind: "walk", t0: t, t1: t + s, path, from: at, to, ball: held });
    at = to;
  };
  const pick = (put: boolean) => {
    const t0 = t;
    add({ kind: "pick", t0, t1: t0 + H.pick, put });
    ball.push({ from: t0 + H.pick * H.grip, to: Infinity, where: put ? "return" : "held" });
    held = !put;
  };
  const goSit = () => {
    if (st === "seat") return;
    if (held) {
      walk(g.ret);
      pick(true);
    }
    walk(g.seatFront);
    add({ kind: "sit", t0: t, t1: t + H.sit });
    st = "seat";
    at = g.seatFront;
  };
  const goReady = (from: number) => {
    idle(from);
    if (st === "ready") return;
    if (st === "seat") {
      add({ kind: "rise", t0: t, t1: t + H.rise });
      st = "stand";
      at = g.seatFront;
    }
    if (!held) {
      walk(g.ret);
      idle(back, "ball");
      pick(false);
    }
    walk(g.address);
    add({ kind: "ready", t0: t, t1: t + H.settle, at: g.address });
    st = "ready";
    at = g.address;
  };
  const bowl = (r: Roll) => {
    const end = rollEnd(r);
    if (r.at + end + H.watchAfter < ls) {
      releases.push({ roll: r, at: r.at });
      ball.push({ from: r.at, to: r.at + ballSeconds(r), where: "lane", roll: r, release: r.at });
      ball.push({ from: r.at + ballSeconds(r), to: r.at + end + H.ballBack, where: "gone" });
      ball.push({ from: r.at + end + H.ballBack, to: Infinity, where: "return" });
      back = r.at + end + H.ballBack;
      return;
    }
    const from = plan.demo ? r.at - r.routine - prepSeconds() - H.settle : t;
    if (st !== "seat" && st !== "ready" && from - t > H.sitWait) goSit();
    goReady(Math.max(t, from));
    const a0 = Math.max(r.at - r.routine, t);
    idle(a0);
    const rh = a0 + r.routine;
    const foul = g.foulAt(r.x);
    const start = at;
    add({ kind: "approach", t0: a0, t1: rh, from: start, to: foul });
    releases.push({ roll: r, at: rh });
    ball.push({ from: rh, to: rh + ballSeconds(r), where: "lane", roll: r, release: rh });
    ball.push({ from: rh + ballSeconds(r), to: rh + end + H.ballBack, where: "gone" });
    ball.push({ from: rh + end + H.ballBack, to: Infinity, where: "return" });
    held = false;
    st = "foul";
    at = foul;
    add({ kind: "follow", t0: rh, t1: rh + H.follow + H.hold + H.recover, at: foul, from: start });
    idle(rh + end + H.watchAfter, "ball");
    back = rh + end + H.ballBack;
  };
  const rolls = [plan.prev, plan.last].filter((r): r is Roll => !!r);
  rolls.forEach((r, i) => {
    const next = rolls[i + 1];
    const closes = plan.demo || (next ? next.engram !== r.engram : plan.over || plan.next !== r.engram);
    if (r.engram) {
      bowl(r);
      if (closes || plan.over) goSit();
      else if (!next) goReady(t);
      return;
    }
    releases.push({ roll: r, at: r.at });
    goSit();
    if (closes && !plan.over) goReady(Math.max(t, r.at + H.react));
  });
  if (!rolls.length) {
    if (plan.next && !plan.over) goReady(Math.max(t, plan.from));
    else goSit();
  }
  idle(Infinity);
  return { segs, releases, ball };
}

export function segAt(sc: Script, now: number): Seg {
  const s = sc.segs;
  for (let i = s.length - 1; i >= 0; i--) if (now >= s[i].t0) return s[i];
  return s[0];
}

export type BallNow = { where: "held" | "lane" | "gone" | "return"; roll?: Roll; release?: number };

export function ballAt(sc: Script, now: number): BallNow {
  let out: BallNow = { where: "return" };
  for (const b of sc.ball) if (now >= b.from && now < b.to) out = { where: b.where, roll: b.roll, release: b.release };
  return out;
}

const scripts = new WeakMap<Plan, Map<number, Script>>();

export function cachedScript(plan: Plan, g: Geo, ls: number): Script {
  let m = scripts.get(plan);
  if (!m) {
    m = new Map();
    scripts.set(plan, m);
  }
  const key = Math.round(ls * 1000);
  let s = m.get(key);
  if (!s) {
    s = scriptOf(plan, g, ls);
    m.set(key, s);
    if (m.size > 8) m.delete(m.keys().next().value!);
  }
  return s;
}
