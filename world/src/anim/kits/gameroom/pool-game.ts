import type { Vec3 } from "../../../character/pose";
import { GAMEROOM_GEAR } from "../../../items/gameroom-gear";
import { fade } from "../../../fx/glow";
import type { Frame } from "../../frame";
import { copiesOf, spot } from "../../spots";
import { clamp01, easedSpeed, pathOf, smooth, spotOf, walkAlong } from "../kit";
import { fadeHeld, lookTo } from "../private/util";
import { stepPath } from "./steps";
import type { Vec2 } from "./billiards";
import type { Ctx, FxState, Info, Kit, Live, MoveDef, Phase, Spot, Staged } from "../types";
import { POOL, clearOfTable, enterFrame, exitFrame, homeOf, scriptOf, shotWith, shown, stanceOf, tableFor, uprightFrame, type Root, type Stance, type Table, type Where } from "./pool";

const P = GAMEROOM_GEAR.pool;

export const POOL_GAME = {
  id: "pool_game",
  ball: 0.028575,
  target: 0.6,
  watch: 0.5,
  margin: 0.5,
  walk: 0.9,
  step: 0.02,
  tries: 120,
  pivot: 0.9,
  stowed: 0.012,
};

const G = POOL_GAME;

type At = { id: number; x: number; z: number };

type Shot = { engram: boolean; at: number; d2: Vec2; fps: number; frames: At[][] };

export type PoolPlan = { balls: At[]; shot: Shot | null };

type Out = { st: Stance; out: Where[]; back: Where[]; walk: number; strike: number };

export function poolPlan(board: Staged | null | undefined, tb: Pick<Table, "L">): PoolPlan | null {
  const stage = board?.view.skill?.pool;
  if (!board || !stage) return null;
  const W = stage.width_mm / 1000;
  const H = stage.height_mm / 1000;
  const sx = (2 * tb.L.xc) / (W - 2 * G.ball);
  const sz = (2 * tb.L.zc) / (H - 2 * G.ball);
  const at = (id: number, x: number, y: number): At => ({ id, x: (x / 1000 - W / 2) * sx, z: (y / 1000 - H / 2) * sz });
  const flat = (f: number[]): At[] => {
    const out: At[] = [];
    for (let i = 0; i + 2 < f.length; i += 3) out.push(at(f[i], f[i + 1], f[i + 2]));
    return out;
  };
  const s = stage.shot;
  let shot: Shot | null = null;
  if (s && s.frames.length > 0) {
    const a = (s.angle_cdeg / 100) * (Math.PI / 180);
    const dx = Math.cos(a) * sx;
    const dz = Math.sin(a) * sz;
    const n = Math.hypot(dx, dz) || 1;
    shot = { engram: s.engram, at: s.at / 1000 + (board.shift ?? 0), d2: [dx / n, dz / n], fps: s.fps, frames: s.frames.map(flat) };
  }
  return { balls: stage.balls.map(([id, x, y]) => at(id, x, y)), shot };
}

export function demoPool(started: number, cycle: number, tb: Pick<Table, "L">): PoolPlan {
  const sc = scriptOf(tb.L, "alone");
  const balls = sc.starts[0].map(([x, z], id) => ({ id, x, z }));
  return { balls, shot: { engram: true, at: started + POOL.enter + cycle * gameLoop(), d2: sc.dirs[0], fps: 30, frames: [balls] } };
}

function cueOf(balls: At[]): At | undefined {
  return balls.find((b) => b.id === 0);
}

export function rootAny(tb: Pick<Table, "L">, cue: Vec2, d2: Vec2): Root {
  const heading = Math.atan2(d2[0], d2[1]) + POOL.open;
  const at = (b: number): Vec2 => [cue[0] - d2[0] * b + d2[1] * POOL.root.side, cue[1] - d2[1] * b - d2[0] * POOL.root.side];
  let back = POOL.root.back;
  for (let i = 0; i < G.tries && !clearOfTable(tb.L, at(back), heading); i++) back += G.step;
  return { root: at(back), heading, back };
}

function crosses(a: Vec2, b: Vec2, hx: number, hz: number): boolean {
  for (let i = 1; i < 20; i++) {
    const k = i / 20;
    const x = a[0] + (b[0] - a[0]) * k;
    const z = a[1] + (b[1] - a[1]) * k;
    if (Math.abs(x) < hx && Math.abs(z) < hz) return true;
  }
  return false;
}

export function around(tb: Pick<Table, "L">, a: Vec2, b: Vec2): Vec2[] {
  const hx = tb.L.w / 2 + G.margin;
  const hz = tb.L.d / 2 + G.margin;
  const inner = [hx * 0.9, hz * 0.9] as const;
  const corners: Vec2[] = [
    [hx, hz],
    [-hx, hz],
    [-hx, -hz],
    [hx, -hz],
  ];
  const options: Vec2[][] = [[a, b], ...corners.map((c) => [a, c, b])];
  for (let i = 0; i < 4; i++) options.push([a, corners[i], corners[(i + 1) % 4], b], [a, corners[(i + 1) % 4], corners[i], b]);
  const len = (p: Vec2[]) => p.slice(1).reduce((s, q, i) => s + Math.hypot(q[0] - p[i][0], q[1] - p[i][1]), 0);
  const ok = options.filter((p) => p.slice(1).every((q, i) => !crosses(p[i], q, inner[0], inner[1])));
  return (ok.length ? ok : options).sort((x, y) => len(x) - len(y))[0];
}

function local(tb: Table, w: Where): Vec2 {
  return tb.local([w.x, 0, w.y]);
}

function world(tb: Table, p: Vec2, heading: number): Where {
  const q = tb.w(p[0], 0, p[1]);
  return { x: q[0], y: q[2], heading };
}

function length(ps: Where[]): number {
  return ps.slice(1).reduce((s, q, i) => s + Math.hypot(q.x - ps[i].x, q.y - ps[i].y), 0);
}

function outOf(tb: Table, shot: Shot): Out | null {
  const cue = cueOf(shot.frames[0]);
  if (!cue) return null;
  const c: Vec2 = [cue.x, cue.z];
  const target: Vec2 = [c[0] + shot.d2[0] * G.target, c[1] + shot.d2[1] * G.target];
  const others = shot.frames[0].filter((b) => b.id !== 0).map((b) => [b.x, b.z] as Vec2);
  const r = rootAny(tb, c, shot.d2);
  const st = stanceOf(tb, "E", c, shot.d2, target, [c, ...others], r);
  const home = homeOf(tb, "E");
  const path = around(tb, local(tb, home), r.root);
  const out = path.map((p, i) => world(tb, p, i === path.length - 1 ? st.root.heading : home.heading));
  const back = [...out].reverse();
  const walk = 2 * G.pivot + length(out) / G.walk;
  return { st, out, back, walk, strike: shot.at + walk + (POOL.strike - POOL.slotMarks[1]) };
}

export function slotOf(tb: Table, plan: PoolPlan): { walk: number; strike: number; root: Where } | null {
  const o = plan.shot && plan.shot.engram ? outOf(tb, plan.shot) : null;
  return o ? { walk: o.walk, strike: o.strike, root: o.st.root } : null;
}

let loopCache: number | null = null;

export function gameLoop(): number {
  loopCache ??= demoLoop(tableFor(spot(copiesOf("pool_table")[0].id)));
  return loopCache;
}

function demoLoop(tb: Table): number {
  const sc = scriptOf(tb.L, "alone");
  const balls = sc.starts[0].map(([x, z], id) => ({ id, x, z }));
  const o = outOf(tb, { engram: true, at: 0, d2: sc.dirs[0], fps: 30, frames: [balls] });
  const walk = o ? o.walk : 0;
  return 2 * walk + POOL.slotMarks[10] - POOL.slotMarks[1] + POOL.home;
}

export function ballsNow(plan: PoolPlan, now: number, tb: Table): At[] {
  const shot = plan.shot;
  if (!shot) return plan.balls;
  const strike = shot.engram ? (outOf(tb, shot)?.strike ?? shot.at) : shot.at;
  const u = now - strike;
  if (u < 0) return shot.frames[0];
  const i = Math.floor(u * shot.fps);
  return i >= shot.frames.length - 1 ? plan.balls : shot.frames[i];
}

function clockOf(ctx: Pick<Ctx, "started">, phase: Phase, t: number, cycle: number): number {
  return (ctx.started ?? 0) + (phase === "enter" ? t : POOL.enter + cycle * gameLoop() + t);
}

function walking(path: Where[], v: number, t: number): Frame {
  const a = path[0];
  const b = path[1] ?? a;
  const travel = Math.atan2(b.x - a.x, b.y - a.y);
  const spin = a.heading + Math.atan2(Math.sin(travel - a.heading), Math.cos(travel - a.heading));
  if (v < G.pivot) return stepPath([a, { ...a, heading: spin }], v / G.pivot, (o) => uprightFrame(o, t));
  const p = pathOf(path.map((w) => ({ x: w.x, y: w.y })));
  const seconds = Math.max(0.01, p.length / G.walk);
  const end = path[path.length - 1];
  const prev = path[path.length - 2] ?? a;
  const arrive = Math.atan2(end.x - prev.x, end.y - prev.y);
  if (v >= G.pivot + seconds) {
    const from = end.heading + Math.atan2(Math.sin(arrive - end.heading), Math.cos(arrive - end.heading));
    return stepPath([{ ...end, heading: from }, end], clamp01((v - G.pivot - seconds) / G.pivot), (o) => uprightFrame(o, t));
  }
  const k = (v - G.pivot) / seconds;
  const f = walkAlong(p, p.length * smooth(clamp01(k)), t, arrive, spin, undefined, undefined, easedSpeed(p.length, seconds));
  const c = uprightFrame({ x: f.x, y: f.y, heading: f.heading }, t);
  f.hands = { R: c.hands.R, L: c.hands.L };
  f.held = c.held;
  return f;
}

function watchFrame(tb: Table, plan: PoolPlan, now: number, t: number): Frame {
  const f = uprightFrame(homeOf(tb, "E"), t);
  const cue = cueOf(ballsNow(plan, now, tb));
  if (cue) lookTo(f, tb.w(cue.x, POOL.watchUp, cue.z), G.watch);
  return f;
}

function opening(u: number): number {
  const m = POOL.slotMarks;
  if (u < m[1] || u >= m[10]) return 1;
  if (u < m[2]) return 1 - smooth((u - m[1]) / (m[2] - m[1]));
  if (u < m[9]) return 0;
  return smooth((u - m[9]) / (m[10] - m[9]));
}

function poolGameBody(ctx: Ctx, phase: Phase, t: number, info: Info): Frame {
  const tb = tableFor(spotOf(ctx));
  if (phase === "enter") return shown(enterFrame(tb, "E", t), smooth(t / POOL.enter));
  if (phase === "exit") return exitFrame(tb, "E", t, info);
  const plan = ctx.board ? poolPlan(ctx.board, tb) : demoPool(ctx.started ?? 0, info.cycle, tb);
  const now = clockOf(ctx, phase, t, info.cycle);
  if (!plan) return shown(uprightFrame(homeOf(tb, "E"), t), 1);
  const shot = plan.shot;
  const o = shot && shot.engram ? outOf(tb, shot) : null;
  if (!shot || !o || now < shot.at) return shown(watchFrame(tb, plan, now, t), 1);
  const v = now - shot.at;
  if (v < o.walk) return shown(walking(o.out, v, t), 1);
  const u = POOL.slotMarks[1] + (v - o.walk);
  if (u < POOL.slotMarks[10]) {
    const ballNow = (): Vec3 => {
      const b = cueOf(ballsNow(plan, now, tb)) ?? cueOf(shot.frames[0])!;
      return tb.w(b.x, tb.L.ballY, b.z);
    };
    return shown(shotWith(tb, o.st, "E", u, t, o.st.root, ballNow), opening(u));
  }
  const w = u - POOL.slotMarks[10];
  if (w < o.walk) return shown(walking(o.back.map((p, i) => (i === 0 ? { ...p, heading: o.st.root.heading } : { ...p, heading: i === o.back.length - 1 ? homeOf(tb, "E").heading : p.heading })), w, t), 1);
  return shown(watchFrame(tb, plan, now, t), 1);
}

export const poolGameFrame = fadeHeld(poolGameBody);

export function gameSighting(loopT: number): boolean {
  const s = spot(copiesOf("pool_table")[0].id);
  const tb = tableFor(s);
  const sc = scriptOf(tb.L, "alone");
  const balls = sc.starts[0].map(([x, z], id) => ({ id, x, z }));
  const o = outOf(tb, { engram: true, at: 0, d2: sc.dirs[0], fps: 30, frames: [balls] });
  if (!o) return false;
  const u = POOL.slotMarks[1] + loopT - o.walk;
  return u >= POOL.slotMarks[1] && u < POOL.slotMarks[10];
}

function poolGameFx(live: Live) {
  const s: Spot = spot(live.id);
  const tb = tableFor(s);
  const named = (n: string) => live.part(n);
  const cue = named("pool.ball.cue");
  const play = P.play.map((_, k) => named(`pool.ball.play.${k}`));
  const rack = live.parts("pool.ball").filter((o) => o.name === "pool.ball");
  const byId = (id: number) => (id === 0 ? cue : (rack[id - 1] ?? null));
  return (st: FxState) => {
    const plan = st.board ? poolPlan(st.board, tb) : st.phase === "loop" ? demoPool(st.started ?? 0, st.cycle, tb) : null;
    if (!plan) return;
    const now = clockOf(st, st.phase === "idle" ? "loop" : st.phase, st.t, st.cycle);
    const on = new Map(ballsNow(plan, now, tb).map((b) => [b.id, b]));
    for (const o of play) if (o) o.visible = false;
    for (let id = 0; id <= rack.length; id++) {
      const o = byId(id);
      if (!o) continue;
      const b = on.get(id);
      fade(o, b ? 1 : 0);
      if (b) o.position.set(b.x, tb.L.ballY, b.z);
    }
  };
}

export function withPoolGame(kit: Kit): Kit {
  const base = kit.moves.find((m) => m.id === "pool")!;
  const move: MoveDef = { ...base, id: G.id, loop: gameLoop(), frame: poolGameFrame };
  return {
    ...kit,
    moves: [...kit.moves, move],
    fx: (live: Live) => {
      const pastime = kit.fx!(live);
      const game = poolGameFx(live);
      const frame = live.parts("pool.rack").map((o) => ({ o, y: o.position.y }));
      return (st: FxState) => {
        const playing = st.move === G.id;
        for (const r of frame) r.o.position.y = playing ? G.stowed : r.y;
        if (!playing) return pastime(st);
        pastime({ ...st, move: "pool" });
        game(st);
      };
    },
  };
}
