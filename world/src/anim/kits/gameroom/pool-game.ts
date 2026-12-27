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
  margin: 0.55,
  walk: 0.9,
  step: 0.02,
  tries: 120,
  pivot: 0.9,
  stowed: 0.012,
  clear: 0.2,
  settle: 1.6,
  edge: 0.24,
};

const G = POOL_GAME;

type At = { id: number; x: number; z: number };

export type Contact = { t: number; hit: string; speed: number };

type Shot = { engram: boolean; at: number; d2: Vec2; fps: number; frames: At[][]; hits: Contact[] };

export type PoolPlan = { balls: At[]; shot: Shot | null };

type Leg = { from: Where; path: Where[]; to: Where; turnAt: "start" | "end" };

type Out = { st: Stance; out: Leg; back: Leg; walk: number; strike: number };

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
    shot = { engram: s.engram, at: s.at / 1000 + (board.shift ?? 0), d2: [dx / n, dz / n], fps: s.fps, frames: s.frames.map(flat), hits: s.hits.map((h) => ({ t: h.t_ms / 1000, hit: h.hit, speed: h.speed_mms / 1000 })) };
  }
  return { balls: stage.balls.map(([id, x, y]) => at(id, x, y)), shot };
}

export function demoPool(started: number, cycle: number, tb: Pick<Table, "L">): PoolPlan {
  const sc = scriptOf(tb.L, "alone");
  const balls = sc.starts[0].map(([x, z], id) => ({ id, x, z }));
  return { balls, shot: { engram: true, at: started + POOL.enter + cycle * gameLoop(), d2: sc.dirs[0], fps: 30, frames: [balls], hits: [] } };
}

function cueOf(balls: At[]): At | undefined {
  return balls.find((b) => b.id === 0);
}

export function rootAny(tb: Pick<Table, "L">, cue: Vec2, d2: Vec2): Root {
  const heading = Math.atan2(d2[0], d2[1]) + POOL.open;
  const at = (b: number): Vec2 => [cue[0] - d2[0] * b + d2[1] * POOL.root.side, cue[1] - d2[1] * b - d2[0] * POOL.root.side];
  const outside = (p: Vec2) => Math.abs(p[0]) >= tb.L.w / 2 + G.edge || Math.abs(p[1]) >= tb.L.d / 2 + G.edge;
  let back = POOL.root.back;
  for (let i = 0; i < G.tries && !(clearOfTable(tb.L, at(back), heading) && outside(at(back))); i++) back += G.step;
  return { root: at(back), heading, back };
}

function ringOf(tb: Pick<Table, "L">): { hx: number; hz: number } {
  return { hx: tb.L.w / 2 + G.margin, hz: tb.L.d / 2 + G.margin };
}

function onRing(p: Vec2, hx: number, hz: number): Vec2 {
  const dx = hx - Math.abs(p[0]);
  const dz = hz - Math.abs(p[1]);
  if (dx <= 0 || dz <= 0) return [Math.max(-hx, Math.min(hx, p[0])), Math.max(-hz, Math.min(hz, p[1]))];
  return dx < dz ? [Math.sign(p[0]) * hx, p[1]] : [p[0], Math.sign(p[1]) * hz];
}

function along(p: Vec2, hx: number, hz: number): number {
  const [x, z] = p;
  if (z >= hz - 1e-9) return hx - x;
  if (x <= -hx + 1e-9) return 2 * hx + (hz - z);
  if (z <= -hz + 1e-9) return 2 * hx + 2 * hz + (x + hx);
  return 4 * hx + 2 * hz + (z + hz);
}

export function around(tb: Pick<Table, "L">, a: Vec2, b: Vec2): Vec2[] {
  const { hx, hz } = ringOf(tb);
  const pa = onRing(a, hx, hz);
  const pb = onRing(b, hx, hz);
  const per = 4 * hx + 4 * hz;
  const mod = (v: number) => ((v % per) + per) % per;
  const corners: [number, Vec2][] = [
    [0, [hx, hz]],
    [2 * hx, [-hx, hz]],
    [2 * hx + 2 * hz, [-hx, -hz]],
    [4 * hx + 2 * hz, [hx, -hz]],
  ];
  const sa = along(pa, hx, hz);
  const sb = along(pb, hx, hz);
  const forward = mod(sb - sa);
  const dir = forward <= per / 2 ? 1 : -1;
  const span = dir > 0 ? forward : per - forward;
  const ordered = corners
    .map(([at, c]) => [dir > 0 ? mod(at - sa) : mod(sa - at), c] as [number, Vec2])
    .filter(([d]) => d > 1e-6 && d < span - 1e-6)
    .sort((x, y) => x[0] - y[0])
    .map(([, c]) => c);
  const path: Vec2[] = [a, pa, ...ordered, pb, b];
  return path.filter((p, i) => i === 0 || Math.hypot(p[0] - path[i - 1][0], p[1] - path[i - 1][1]) > 1e-3);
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
  const h = local(tb, home);
  const ring = around(tb, h, r.root);
  const toward = ring[1] ?? r.root;
  const n = Math.hypot(toward[0] - h[0], toward[1] - h[1]) || 1;
  const step = Math.min(G.clear, n * 0.5);
  const near: Vec2 = [h[0] + ((toward[0] - h[0]) / n) * step, h[1] + ((toward[1] - h[1]) / n) * step];
  const pts = [near, ...ring.slice(1, -1)];
  const path = pts.map((p) => world(tb, p, 0));
  const out: Leg = { from: home, path, to: st.root, turnAt: "end" };
  const back: Leg = { from: st.root, path: [...path].reverse(), to: home, turnAt: "start" };
  const walk = G.pivot + G.settle + length(path) / G.walk;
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
  const o = outOf(tb, { engram: true, at: 0, d2: sc.dirs[0], fps: 30, frames: [balls], hits: [] });
  const walk = o ? o.walk : 0;
  return 2 * walk + POOL.slotMarks[10] - POOL.slotMarks[1] + POOL.home;
}

function strikeOf(shot: Shot, tb: Table): number {
  return shot.engram ? (outOf(tb, shot)?.strike ?? shot.at) : shot.at;
}

export function contactsBetween(plan: PoolPlan, from: number, to: number, tb: Table): Contact[] {
  const shot = plan.shot;
  if (!shot || !shot.hits.length || to <= from) return [];
  const strike = strikeOf(shot, tb);
  return shot.hits.filter((h) => strike + h.t > from && strike + h.t <= to);
}

export function ballsNow(plan: PoolPlan, now: number, tb: Table): At[] {
  const shot = plan.shot;
  if (!shot) return plan.balls;
  const strike = strikeOf(shot, tb);
  const u = now - strike;
  if (u < 0) return shot.frames[0];
  const i = Math.floor(u * shot.fps);
  return i >= shot.frames.length - 1 ? plan.balls : shot.frames[i];
}

function clockOf(ctx: Pick<Ctx, "started">, phase: Phase, t: number, cycle: number): number {
  return (ctx.started ?? 0) + (phase === "enter" ? t : POOL.enter + cycle * gameLoop() + t);
}

function walking(leg: Leg, v: number, t: number): Frame {
  const p = pathOf(leg.path.map((w) => ({ x: w.x, y: w.y })));
  const seconds = Math.max(0.01, p.length / G.walk);
  const speed = easedSpeed(p.length, seconds);
  const at = (d: number) => walkAlong(p, d, t, undefined, undefined, undefined, undefined, speed);
  const first = at(0);
  const last = at(p.length);
  const start: Where = { x: first.x, y: first.y, heading: first.heading };
  const end: Where = { x: last.x, y: last.y, heading: last.heading };
  const near = (a: Where, b: Where): Where => ({ ...b, heading: a.heading + Math.atan2(Math.sin(b.heading - a.heading), Math.cos(b.heading - a.heading)) });
  const head = leg.turnAt === "start" ? G.settle : G.pivot;
  const tail = leg.turnAt === "end" ? G.settle : G.pivot;
  const body = (o: Where) => uprightFrame(o, t);
  if (v < head) {
    const route = leg.turnAt === "start" ? [leg.from, { ...start, heading: leg.from.heading }, near(leg.from, start)] : [leg.from, near(leg.from, start)];
    return stepPath(route, v / head, body);
  }
  if (v >= head + seconds) {
    const k = clamp01((v - head - seconds) / tail);
    const turned = near(end, { ...end, heading: leg.to.heading });
    const route = leg.turnAt === "end" ? [end, turned, { ...leg.to, heading: turned.heading }] : [end, near(end, leg.to)];
    return stepPath(route, k, body);
  }
  const f = at(p.length * smooth(clamp01((v - head) / seconds)));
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
  if (w < o.walk) return shown(walking(o.back, w, t), 1);
  return shown(watchFrame(tb, plan, now, t), 1);
}

export const poolGameFrame = fadeHeld(poolGameBody);

function demoOut(): Out | null {
  const s = spot(copiesOf("pool_table")[0].id);
  const tb = tableFor(s);
  const sc = scriptOf(tb.L, "alone");
  const balls = sc.starts[0].map(([x, z], id) => ({ id, x, z }));
  return outOf(tb, { engram: true, at: 0, d2: sc.dirs[0], fps: 30, frames: [balls], hits: [] });
}

export function gameWalking(loopT: number): boolean {
  const o = demoOut();
  if (!o) return false;
  const back = o.walk + POOL.slotMarks[10] - POOL.slotMarks[1];
  return loopT < o.walk || (loopT >= back && loopT < back + o.walk);
}

export function gameSighting(loopT: number): boolean {
  const s = spot(copiesOf("pool_table")[0].id);
  const tb = tableFor(s);
  const sc = scriptOf(tb.L, "alone");
  const balls = sc.starts[0].map(([x, z], id) => ({ id, x, z }));
  const o = outOf(tb, { engram: true, at: 0, d2: sc.dirs[0], fps: 30, frames: [balls], hits: [] });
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
