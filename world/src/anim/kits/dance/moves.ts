import type { Vec3 } from "../../../character/pose";
import { planOf, plan, stopIndex, timeOf, type Plan } from "../../../dance/clock";
import { DANCE } from "../../../dance/rules";
import { house } from "../../../house";
import type { Frame } from "../../frame";
import { walkRoute } from "../../spots";
import { origin, plantStep, posed, travel } from "../corridor/common";
import { clamp01, seated, standing, type Seat } from "../kit";
import { sitDown, standUp } from "../salon/common";
import type { Ctx, Info, MoveDef, Origin, Phase, Spot } from "../types";
import { BARRE, barreFrame } from "./barre";
import { DRILL, FREE, centreFrame, phraseLoop } from "./centre";

function firstPhrase(p: Plan): number {
  const w = p.centre[0];
  return timeOf(p.songs[w.song], w.from);
}

export const DANCE_ENTER = Math.round(firstPhrase(planOf(DANCE.dance, null)) * 1000) / 1000;
export const PRACTICE_ENTER = Math.round(firstPhrase(planOf(DANCE.practice, null)) * 1000) / 1000;
export const DANCE_LOOP = Math.round(phraseLoop(DANCE.fallback) * 1000) / 1000;

const MIRROR_Y = (() => {
  const m = house.obstacles.find((o) => o.name === DANCE.mirror);
  return m ? m.box[3] : 0;
})();

function originOf(s: Spot): Origin {
  return origin(s.stand.x, s.stand.y, s.look);
}

function mirrorAt(o: Origin): Vec3 {
  return [o.x, 1.5, MIRROR_Y];
}

function walking(a: Origin, b: Origin, k: number, time: number, seconds: number): Frame {
  const via = walkRoute({ x: a.x, y: a.y }, { x: b.x, y: b.y }).slice(1, -1);
  return travel(a, b, clamp01(k), time, via, seconds);
}

export function danceAt(ctx: Ctx, kind: string, time: number): Frame {
  const p = plan(kind, ctx.track);
  const stops = ctx.stops.length ? ctx.stops : [ctx.spot!];
  const mark = originOf(stops[stops.length - 1]);
  if (kind === DANCE.dance) return centreFrame(mark, p, time, time, FREE, mirrorAt(mark));
  const barre = stops[0];
  const facing = originOf(barre);
  const at = origin(facing.x, facing.y, facing.heading - Math.PI / 2);
  const close = p.barreEnd + DANCE.centreWalk * 0.2;
  if (time < BARRE.turn) return plantStep(posed(facing, time), barreFrame(at, barre, p, BARRE.turn, BARRE.turn), time / BARRE.turn);
  if (time < close) return barreFrame(at, barre, p, time, time);
  const end = p.barreEnd + DANCE.centreWalk;
  if (time < end) return walking(at, mark, (time - close) / (end - close), time, end - close);
  return centreFrame(mark, p, time, time, DRILL, mirrorAt(mark));
}

function clockOf(m: Pick<MoveDef, "enter" | "loop">, phase: Phase, t: number, info: Info): number {
  return phase === "enter" ? t : m.enter + info.cycle * m.loop + t;
}

function exitHome(ctx: Ctx, kind: string, time: number): Origin {
  const stops = ctx.stops.length ? ctx.stops : [ctx.spot!];
  return originOf(stops[kind === DANCE.practice ? stopIndex(kind, ctx.track, time) : stops.length - 1]);
}

function settle(from: Frame, home: Origin, t: number, span: number): Frame {
  const k = clamp01(t / span);
  const d = Math.hypot(home.x - from.x, home.y - from.y);
  if (d < 0.45) return plantStep(from, posed(home, t), k);
  const f = walking(origin(from.x, from.y, from.heading), home, k, t, span);
  return k < 0.25 ? plantStep(from, f, k / 0.25) : f;
}

function danceMove(id: string, item: string, enter: number, stops: string[]): MoveDef {
  const m: MoveDef = {
    id,
    group: "idle_time",
    item,
    held: null,
    enter,
    loop: DANCE_LOOP,
    exit: DANCE.exit,
    ...(stops.length ? { stops } : {}),
    facing: "free",
    allow: [{ body: /^(hand|forearm)\.L$/, part: /^barre\.(rail|bracket)/ }],
    frame(ctx: Ctx, phase: Phase, t: number, info: Info): Frame {
      if (phase === "exit") {
        const st = info.stopped;
        const at = st ? (st.phase === "enter" ? st.t : m.enter + info.cycle * m.loop + st.t) : m.enter;
        const from = info.from ?? danceAt(ctx, id, at);
        return settle(from, exitHome(ctx, id, at), t, DANCE.exit);
      }
      return danceAt(ctx, id, clockOf(m, phase, t, info));
    },
  };
  return m;
}

export const dance = danceMove(DANCE.dance, DANCE.mark, DANCE_ENTER, []);

export const practice = danceMove(DANCE.practice, DANCE.barre, PRACTICE_ENTER, [DANCE.barre, DANCE.mark]);

export const WATCH = { enter: 3.0, loop: 6.0, exit: 2.4, height: 0.46, front: 0.41, nod: 0.05, lean: 0.04 };

const MARK_AT: Vec3 = (() => {
  const m = house.items.find((i) => i.item === DANCE.mark);
  return m ? [(m.box[0] + m.box[2]) / 2, 1.2, (m.box[1] + m.box[3]) / 2] : [0, 1.2, 0];
})();

function seatOf(s: Spot): Seat {
  return { x: s.pose.x, y: s.pose.y, heading: s.poseLook, height: WATCH.height };
}

function watching(s: Spot, t: number): Frame {
  const f = seated(seatOf(s), t);
  const nod = Math.sin((2 * Math.PI * t) / WATCH.loop);
  f.body.joints.neck[0] += WATCH.nod * Math.max(0, nod);
  f.body.joints.spine[0] += WATCH.lean * (0.5 - 0.5 * Math.cos((2 * Math.PI * t) / WATCH.loop));
  f.look = { p: MARK_AT, w: 0.75 };
  return f;
}

function robotFrame(ctx: Ctx, phase: Phase, t: number, info: Info): Frame {
  const s = ctx.spot!;
  const stand = standing(s.stand.x, s.stand.y, s.look, t);
  if (phase === "enter") return t >= WATCH.enter ? watching(s, 0) : sitDown(stand, seatOf(s), clamp01(t / WATCH.enter), t, WATCH.front);
  if (phase === "loop") return watching(s, t);
  const st = info.stopped;
  if (st?.phase === "enter" && st.t < WATCH.enter) return sitDown(stand, seatOf(s), clamp01(st.t / WATCH.enter) * (1 - clamp01(t / WATCH.exit)), t, WATCH.front);
  return standUp(stand, seatOf(s), clamp01(t / WATCH.exit), t, WATCH.front);
}

export const robotWatch: MoveDef = {
  id: DANCE.robot,
  group: "robot",
  item: DANCE.bench,
  held: null,
  enter: WATCH.enter,
  loop: WATCH.loop,
  exit: WATCH.exit,
  facing: "free",
  allow: [{ body: /^(hips|thigh\.[LR]|spine)$/, part: /^bench\./ }],
  frame: robotFrame,
};
