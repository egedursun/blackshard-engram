import * as THREE from "three";
import { GAMEROOM_GEAR } from "../../../items/gameroom-gear";
import type { DartStage, VisitStage } from "../../../protocol";
import type { Frame, Held } from "../../frame";
import { spot } from "../../spots";
import { spotOf } from "../kit";
import { FADE, fadeHeld, lookTo } from "../private/util";
import { stepTo } from "./steps";
import type { Ctx, FxState, Info, Kit, Live, MoveDef, Phase, Spot, Staged } from "../types";
import { DARTS, DARTS_LOOP, DART_TIMES, landing, aimQuat, boardPoint, dartHeld, enterFrame, exitFrame, flight, geoOf, loopFrame, pullOrder, releasePoint, rest, stance, stuckPose, throwing, type Geo, type Land } from "./darts";

const D = GAMEROOM_GEAR.dart;

export const DARTS_GAME = {
  id: "darts_game",
  loop: DARTS_LOOP,
  scale: D.board / 170,
  edge: D.surround * 0.96,
  ready: DART_TIMES.set - DART_TIMES.look,
  watch: 0.5,
};

const G = DARTS_GAME;

export function boardSpot(d: DartStage): [number, number] {
  const x = d.x_mm * G.scale;
  const y = d.y_mm * G.scale;
  const r = Math.hypot(x, y);
  return r > G.edge ? [(x / r) * G.edge, (y / r) * G.edge] : [x, y];
}

type Visit = { engram: boolean; from: number; darts: { spot: [number, number]; at: number }[] };

export type Plan = { visits: Visit[]; engram: number };

export function planOf(board: Staged | null | undefined): Plan | null {
  const stage = board?.view.skill;
  if (!board || !stage || stage.visits.length === 0) return null;
  const sec = (ms: number) => ms / 1000 + (board.shift ?? 0);
  const visits = stage.visits.map((v: VisitStage) => ({ engram: v.engram, from: sec(v.from), darts: v.darts.map((d) => ({ spot: boardSpot(d), at: sec(d.at) })) }));
  let engram = -1;
  visits.forEach((v, i) => {
    if (v.engram) engram = i;
  });
  return { visits, engram };
}

export function demoPlan(started: number, cycle: number): Plan {
  const from = started + DARTS.enter + cycle * G.loop + DART_TIMES.look;
  const ready = from + G.ready;
  const prev = { engram: false, from: from - G.loop, darts: [0, 1, 2].map((k) => ({ spot: landing(cycle - 1, k), at: from - G.loop })) };
  const own = { engram: true, from, darts: [0, 1, 2].map((k) => ({ spot: landing(cycle, k), at: ready + k * DARTS.throw })) };
  return { visits: [prev, own], engram: 1 };
}

function before(plan: Plan, i: number): [number, number][] {
  const prev = plan.visits[i - 1];
  return [0, 1, 2].map((k) => prev?.darts[k]?.spot ?? D.rest[k]);
}

export type Throws = { start: number; ready: number; times: number[] };

export function throwsOf(plan: Plan): Throws | null {
  if (plan.engram < 0) return null;
  const v = plan.visits[plan.engram];
  const ready = v.from + G.ready;
  const times: number[] = [];
  let last = -Infinity;
  for (const d of v.darts) {
    const t = Math.max(d.at, ready, last + DARTS.throw);
    times.push(t);
    last = t;
  }
  return { start: v.from, ready, times };
}

function landOf(plan: Plan): Land {
  const prev = before(plan, plan.engram);
  const own = plan.visits[plan.engram]?.darts ?? [];
  return (cycle, k) => (cycle >= 1 ? (own[k]?.spot ?? DARTS.aimT20) : prev[k]);
}

function clockOf(ctx: Pick<Ctx, "started">, phase: Phase, t: number, cycle: number): number {
  return (ctx.started ?? 0) + (phase === "enter" ? t : DARTS.enter + cycle * G.loop + t);
}

function watching(g: Geo, t: number): Frame {
  const f = rest(g, t);
  lookTo(f, boardPoint(g.s, [0, 0]), G.watch);
  return f;
}

function airborne(g: Geo, th: Throws, now: number): Held[] {
  const out: Held[] = [];
  th.times.forEach((start, k) => {
    const release = start + DARTS.marks[4];
    if (now < release) return;
    const f = stance(g, release);
    const fl = flight(releasePoint(g, f, k, 1), stuckPose(g.s, g.land(1, k)).at);
    const u = now - release;
    if (u >= fl.time + FADE.span) return;
    const land = stuckPose(g.s, g.land(1, k));
    if (u >= fl.time) {
      out.push({ ...dartHeld(k, f, land.at, land.quat, null), opacity: 1 - (u - fl.time) / FADE.span });
      return;
    }
    const s = fl.at(u);
    out.push(dartHeld(k, f, s.p, aimQuat(s.v), null));
  });
  return out;
}

function gameBody(ctx: Ctx, phase: Phase, t: number, info: Info): Frame {
  const s = spotOf(ctx);
  const plan = ctx.board ? planOf(ctx.board) : demoPlan(ctx.started ?? 0, info.cycle);
  const g = geoOf(s, plan ? landOf(plan) : undefined);
  if (phase === "enter") return enterFrame(g, t);
  if (phase === "exit") return exitFrame(g, t, info);
  const now = clockOf(ctx, phase, t, info.cycle);
  const th = plan ? throwsOf(plan) : null;
  if (!plan || !th || now < th.start) return watching(g, t);
  if (now < th.ready) return loopFrame(g, DART_TIMES.look + (now - th.start), 1);
  const n = th.times.length;
  const done = n >= 3 || plan.engram < plan.visits.length - 1;
  const k = th.times.findIndex((start, i) => now >= start && (i === n - 1 || now < th.times[i + 1]));
  let f: Frame;
  if (n === 0 || now < th.times[0]) f = done ? watching(g, t) : throwing(g, t, Math.min(n, 2), 0, 1);
  else if (k === n - 1 && now - th.times[k] >= DARTS.throw) {
    const after = now - th.times[k] - DARTS.throw;
    f = done ? stepTo(throwing(g, t, k, DARTS.throw, 1), watching(g, t), Math.min(1, after / DARTS.after)) : throwing(g, t, n, 0, 1);
    if (done) f.held = [];
  } else f = throwing(g, t, k, Math.min(DARTS.throw, now - th.times[k]), 1);
  return f;
}

const fadedBody = fadeHeld(gameBody);

export function gameFrame(ctx: Ctx, phase: Phase, t: number, info: Info): Frame {
  const f = fadedBody(ctx, phase, t, info);
  if (phase !== "loop") return f;
  const plan = ctx.board ? planOf(ctx.board) : demoPlan(ctx.started ?? 0, info.cycle);
  const th = plan ? throwsOf(plan) : null;
  if (!plan || !th) return f;
  const g = geoOf(spotOf(ctx), landOf(plan));
  const air = airborne(g, th, clockOf(ctx, phase, t, info.cycle));
  const kinds = new Set(air.map((h) => h.kind));
  f.held = [...f.held.filter((h) => !(h.hand === "R" && kinds.has(h.kind))), ...air];
  return f;
}

export type GameDart = { k: number; spot: [number, number]; shown: boolean };

export function gameDarts(s: Spot, st: Pick<FxState, "board" | "started" | "phase" | "t" | "cycle">): GameDart[] {
  const plan = st.board ? planOf(st.board) : st.phase === "loop" ? demoPlan(st.started ?? 0, st.cycle) : null;
  const idle = [0, 1, 2].map((k) => ({ k, spot: D.rest[k], shown: true }));
  if (!plan) return idle;
  const now = st.phase === "enter" ? (st.started ?? 0) + st.t : clockOf(st, st.phase === "idle" ? "loop" : st.phase, st.t, st.cycle);
  const th = throwsOf(plan);
  const g = geoOf(s, landOf(plan));
  let shown: GameDart[] = idle;
  plan.visits.forEach((v, i) => {
    if (now < v.from && i > 0) return;
    if (v.engram && th && i === plan.engram) {
      const prev = before(plan, i);
      const order = pullOrder(0, g.land);
      const pulled = (k: number) => th.start + (DART_TIMES.walk - DART_TIMES.look) + DARTS.pull * order.indexOf(k) + DARTS.pullMarks[1];
      shown = [0, 1, 2].map((k) => {
        const start = th.times[k];
        if (start !== undefined) {
          const release = start + DARTS.marks[4];
          const f = stance(g, release);
          const land = release + flight(releasePoint(g, f, k, 1), stuckPose(s, g.land(1, k)).at).time;
          if (now >= land) return { k, spot: g.land(1, k), shown: true };
        }
        return { k, spot: prev[k], shown: now < pulled(k) };
      });
      return;
    }
    const landed = v.darts.filter((d) => now >= d.at);
    if (landed.length === 0) return;
    shown = [0, 1, 2].map((k) => (v.darts[k] && now >= v.darts[k].at ? { k, spot: v.darts[k].spot, shown: true } : { k, spot: D.rest[k], shown: false }));
  });
  return shown;
}

function gameFx(live: Live) {
  const s = spot(live.id);
  const parts = [0, 1, 2].map((k) => live.part(`dart.stuck.${k}`));
  const holder = live.model.parent!;
  return (st: FxState) => {
    holder.updateMatrixWorld(true);
    const inv = holder.matrixWorld.clone().invert();
    const invQ = new THREE.Quaternion().setFromRotationMatrix(holder.matrixWorld).invert();
    for (const d of gameDarts(s, st)) {
      const o = parts[d.k];
      if (!o) continue;
      o.visible = d.shown;
      const p = stuckPose(s, d.spot);
      o.position.copy(new THREE.Vector3(...p.at).applyMatrix4(inv));
      o.quaternion.copy(invQ.clone().multiply(p.quat));
    }
  };
}

export function withDartsGame(kit: Kit): Kit {
  const base = kit.moves.find((m) => m.id === "darts")!;
  const move: MoveDef = { ...base, id: G.id, loop: G.loop, stops: ["dartboard"], frame: gameFrame };
  return {
    ...kit,
    moves: [...kit.moves, move],
    fx: (live: Live) => {
      const pastime = kit.fx!(live);
      const game = gameFx(live);
      return (st: FxState) => (st.move === G.id ? game(st) : pastime(st));
    },
  };
}
