import type { Point } from "../../../layout";
import type { Origin } from "../types";
import { STEPS } from "../gameroom/steps";
import { ARCHERY_HOUSE, type Geo, type Plan, type Shot } from "./plan";

const H = ARCHERY_HOUSE;

export type Place = "wait" | "line" | "seat";

export type Seg =
  | { kind: "stand"; t0: number; t1: number; at: Origin }
  | { kind: "seat"; t0: number; t1: number }
  | { kind: "rise"; t0: number; t1: number }
  | { kind: "sit"; t0: number; t1: number }
  | { kind: "walk"; t0: number; t1: number; path: Point[]; from: Origin; to: Origin }
  | { kind: "fetch"; t0: number; t1: number; from: "carry" | "low" }
  | { kind: "ready"; t0: number; t1: number }
  | { kind: "shot"; t0: number; t1: number; shot: Shot; release: number; stow: number };

export type Landing = { shot: Shot; land: number; release: number | null };

export type Script = { segs: Seg[]; landings: Landing[] };

function turnGap(a: number, b: number): number {
  return Math.abs(Math.atan2(Math.sin(b - a), Math.cos(b - a)));
}

export function pivotTime(a: number, b: number): number {
  return H.pivot * Math.max(1, Math.ceil(turnGap(a, b) / STEPS.turn));
}

export function walkPivots(path: Point[], from: Origin, to: Origin): [number, number] {
  const n = path.length;
  const first = Math.atan2(path[1].x - path[0].x, path[1].y - path[0].y);
  const last = Math.atan2(path[n - 1].x - path[n - 2].x, path[n - 1].y - path[n - 2].y);
  return [pivotTime(from.heading, first), pivotTime(last, to.heading)];
}

export function walkTime(path: Point[], from: Origin, to: Origin): number {
  let d = 0;
  for (let i = 1; i < path.length; i++) d += Math.hypot(path[i].x - path[i - 1].x, path[i].y - path[i - 1].y);
  if (d < 0.02) return Math.max(0.3, (turnGap(from.heading, to.heading) / Math.PI) * 0.9);
  const [a, b] = walkPivots(path, from, to);
  return a + b + d / H.walk;
}

export function shotSeconds(s: Shot): number {
  return (s.routine?.release ?? 0) + H.follow + H.lower;
}

export function prepSeconds(g: Geo): number {
  return walkTime([g.wait, g.front, g.line], g.wait, g.line) + H.fetch + H.settle;
}

function endDone(plan: Plan, i: number): boolean {
  const s = plan.shots[i];
  const next = plan.shots[i + 1];
  if (next) return next.end !== s.end;
  if (plan.over) return true;
  const n = plan.shots.filter((x) => x.end === s.end);
  const mine = n.filter((x) => x.engram).length;
  return mine >= 3 && n.length - mine >= 3;
}

export function scriptOf(plan: Plan, g: Geo, ls: number): Script {
  const segs: Seg[] = [];
  const landings: Landing[] = [];
  let t = ls;
  let place: Place | "start" = "start";
  let at: Origin = g.start;
  const add = (s: Seg) => {
    if (s.t1 > s.t0 + 1e-6) segs.push(s);
    t = Math.max(t, s.t1);
  };
  const idle = (until: number) => {
    if (until <= t) return;
    if (place === "seat") add({ kind: "seat", t0: t, t1: until });
    else if (place === "line") add({ kind: "ready", t0: t, t1: until });
    else add({ kind: "stand", t0: t, t1: until, at });
  };
  const walk = (path: Origin[]) => {
    path.forEach((stop, k) => {
      const next = path[k + 1];
      const to = next ? { ...stop, heading: Math.atan2(next.x - stop.x, next.y - stop.y) } : stop;
      const pts = [at, to];
      add({ kind: "walk", t0: t, t1: t + walkTime(pts, at, to), path: pts, from: at, to });
      at = to;
    });
  };
  const toWait = () => {
    if (place === "wait") return;
    if (place === "seat") {
      add({ kind: "rise", t0: t, t1: t + H.rise });
      at = g.seatFront;
      walk([g.wait]);
    } else if (place === "line") walk([g.front, g.wait]);
    else walk([g.gallery, g.wait]);
    place = "wait";
  };
  const toSeat = () => {
    if (place === "seat") return;
    toWait();
    walk([g.seatFront]);
    add({ kind: "sit", t0: t, t1: t + H.sit });
    place = "seat";
    at = g.seatFront;
  };
  const toLine = (from: number) => {
    idle(from);
    if (place === "line") return;
    toWait();
    walk([g.front, g.line]);
    place = "line";
    at = g.line;
    add({ kind: "fetch", t0: t, t1: t + H.fetch, from: "carry" });
    add({ kind: "ready", t0: t, t1: t + H.settle });
  };
  const nextIsEngram = (i: number) => {
    const next = plan.shots[i + 1];
    return next ? next.engram : plan.next && !plan.over;
  };
  const opening = plan.shots[0];
  if (opening ? opening.engram : plan.next && !plan.over) toLine(t);
  else toWait();
  plan.shots.forEach((s, i) => {
    if (s.engram) {
      toLine(t);
      const a0 = Math.max(s.at, t);
      idle(a0);
      const release = a0 + (s.routine?.release ?? 0);
      const again = nextIsEngram(i) && !plan.over;
      const stow = again ? 0 : H.stow;
      add({ kind: "shot", t0: a0, t1: a0 + shotSeconds(s) + stow, shot: s, release, stow });
      landings.push({ shot: s, land: release + H.flight, release });
      place = "line";
      at = g.line;
      if (again) {
        add({ kind: "fetch", t0: t, t1: t + H.fetch, from: "low" });
        add({ kind: "ready", t0: t, t1: t + H.settle });
      } else if (endDone(plan, i) && !plan.over) {
        toWait();
        idle(t + H.sitAfter);
        toSeat();
      } else toWait();
      return;
    }
    landings.push({ shot: s, land: s.at + s.flight, release: null });
    if (nextIsEngram(i)) toLine(Math.max(t, s.at + H.react));
    else if (endDone(plan, i) && !plan.over) toSeat();
  });
  idle(Infinity);
  return { segs, landings };
}

export function segAt(sc: Script, now: number): Seg {
  const s = sc.segs;
  for (let i = s.length - 1; i >= 0; i--) if (now >= s[i].t0) return s[i];
  return s[0];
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

export type Stuck = { index: number; spot: [number, number]; engram: boolean };

export function stuckAt(sc: Script, now: number): Stuck[] {
  const landed = sc.landings.filter((l) => l.land <= now);
  if (!landed.length) return [];
  const last = landed.reduce((a, b) => (b.land >= a.land ? b : a));
  return landed.filter((l) => l.shot.end === last.shot.end).map((l) => ({ index: l.shot.index, spot: l.shot.spot, engram: l.shot.engram }));
}

export type Flying = { landing: Landing; u: number };

export function flyingAt(sc: Script, now: number): Flying | null {
  for (const l of sc.landings) if (l.release !== null && now >= l.release && now < l.land) return { landing: l, u: (now - l.release) / (l.land - l.release) };
  return null;
}
