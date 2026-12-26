import * as THREE from "three";
import type { Pose, Vec3 } from "../../../character/pose";
import { fade } from "../../../fx/glow";
import { GAMEROOM_GEAR, foosLayout, type FoosLayout } from "../../../items/gameroom-gear";
import { G, mat } from "../../../items/kit";
import { frame, toRoot, toWorld, type Frame } from "../../frame";
import { ANKLE } from "../../ik";
import { smooth } from "../../sequence";
import { spot } from "../../spots";
import { calmBody, nudge } from "../../stance";
import { spotOf } from "../kit";
import { clamp01, step } from "../private/util";
import type { Ctx, FxState, Info, Kit, Live, MoveDef, Phase, Spot } from "../types";
import { sighted } from "./sight";
import { add, eased, flight, localOf, mixV, scalar, sideDir, sidePoint, worldOf, type Key, type Side } from "./tabletop";

const F = GAMEROOM_GEAR.foos;

type Role = 0 | 1;
type Mode = "def" | "guard" | "mid" | "att";
type Pt = [number, number];

type Path = { t: number; p: Pt; stop?: boolean; drag?: boolean }[];
type Kick = { t: number; rod: number };
type Slide = { rod: number; keys: [number, number][] };
type Switch = { t: number; role: Role; mode: Mode };
type Serve = { role: Role; t: number };
type Plan = { loop: number; path: Path; goal: number; kicks: Kick[]; lifts: { rod: number; after: number }[]; slides: Slide[]; modes: Switch[]; serve: Serve | null; scorer: Role };

export const FOOS = {
  enter: 1.6,
  exit: 1.4,
  exitMarks: [0, 0.5, 1.4],
  step: 0.08,
  view: { face: 1.2, open: 1, upright: 1 },
  goalSettle: 0.25,
  shuffle: { share: 0.8, max: 0.3, time: 0.26, lift: 0.045, toe: 0.2 },
  ball: F.ball,
  front: 0.032,
  lift: 1.4,
  kick: { back: 0.15, follow: 0.1, settle: 0.4, wind: 0.75, through: 1.1 },
  pass: { up: 0.12, band: 0.05, past: 0.03, down: 0.16, step: 0.002 },
  hand: { up: 0.016, arc: 0.07, travel: 0.26, elbowL: [0.7, -1, -0.4] as Vec3, elbowR: [-0.7, -1, -0.4] as Vec3, wristL: [0, 0, -0.2] as Vec3, wristR: [0, 0, 0.2] as Vec3, roll: 0.5, hold: -0.025 },
  stance: { hips: -0.002, back: -0.05, lean: [0.38, 0.16, 0.1, -0.36] as [number, number, number, number], spread: 0.15, knee: 0.22, shift: 0.035, turn: 0.12 },
  serve: { leave: 1.3, cup: 0.75, grab: 0.6, lift: 0.25, drop: 0.2, back: 0.5, appear: 0.9, high: 0.035, over: [0, 0.035, -0.005] as Vec3 },
  enterMarks: [0, 0.6, 1.0],
  modes: { def: ["goalie", "def"], guard: ["goalie", "mid"], mid: ["def", "mid"], att: ["mid", "att"] } as Record<Mode, [string, string]>,
  roles: { goalie: [0, 7], def: [1, 6], mid: [3, 4], att: [5, 2] } as Record<string, [number, number]>,
  duel: {
    loop: 6.0,
    goal: 3.9,
    scorer: 0 as Role,
    path: [
      { t: 0, p: [0, 0.3] },
      { t: 0.7, p: [0.0305, 0.02], stop: true },
      { t: 0.95, p: [0.0305, 0.02] },
      { t: 1.35, p: [-0.2195, -0.08], stop: true },
      { t: 1.75, p: [-0.2195, -0.08] },
      { t: 1.84, p: [-0.4055, 0] },
      { t: 2.25, p: [-0.0305, 0.03], stop: true },
      { t: 2.75, p: [-0.0305, 0.03] },
      { t: 3.15, p: [0.2195, 0.12], stop: true },
      { t: 3.25, p: [0.2195, 0.12] },
      { t: 3.5, p: [0.2195, 0], drag: true },
      { t: 3.75, p: [0.2195, 0] },
      { t: 3.875, p: [0.53, -0.035] },
      { t: 3.92, p: [0.6, -0.04] },
    ] as Path,
    kicks: [
      { t: 0.95, rod: 4 },
      { t: 1.75, rod: 2 },
      { t: 1.84, rod: 0 },
      { t: 2.75, rod: 3 },
      { t: 3.75, rod: 5 },
    ],
    lifts: [
      { rod: 2, after: 0.95 },
      { rod: 3, after: 1.84 },
      { rod: 5, after: 2.75 },
    ],
    slides: [
      { rod: 4, keys: [[0.3, 0], [0.6, 0.02], [1.3, 0.02], [1.55, 0]] },
      { rod: 3, keys: [[0.5, 0], [0.8, 0.039], [2.05, 0.039], [2.15, 0.03], [3.0, 0.03], [3.3, 0]] },
      { rod: 2, keys: [[0.6, 0], [0.9, -0.08], [2.3, -0.08], [2.6, 0]] },
      { rod: 5, keys: [[2.56, 0], [2.75, 0.12], [3.25, 0.12], [3.5, 0]] },
      { rod: 7, keys: [[3.6, 0], [3.8, 0.06], [4.2, 0.06], [4.5, 0]] },
    ] as Slide[],
    modes: [
      { t: 0, role: 0, mode: "mid" },
      { t: 0, role: 1, mode: "att" },
      { t: 1.3, role: 0, mode: "guard" },
      { t: 2.2, role: 0, mode: "att" },
      { t: 3.0, role: 1, mode: "def" },
      { t: 4.8, role: 1, mode: "mid" },
    ] as Switch[],
  },
  solo: {
    loop: 5.0,
    goal: 2.4,
    scorer: 0 as Role,
    path: [
      { t: 0, p: [0, 0.3] },
      { t: 0.7, p: [-0.0305, 0.06], stop: true },
      { t: 1.2, p: [-0.0305, 0.06] },
      { t: 1.55, p: [0.2195, 0.049], stop: true },
      { t: 1.75, p: [0.2195, 0.049] },
      { t: 2.0, p: [0.2195, -0.06], drag: true },
      { t: 2.25, p: [0.2195, -0.06] },
      { t: 2.37, p: [0.53, -0.062] },
      { t: 2.41, p: [0.6, -0.062] },
    ] as Path,
    kicks: [
      { t: 1.2, rod: 3 },
      { t: 2.25, rod: 5 },
    ],
    lifts: [{ rod: 5, after: 1.2 }],
    slides: [
      { rod: 3, keys: [[0.5, 0], [0.65, 0.06], [1.6, 0.06], [1.9, 0]] },
      { rod: 5, keys: [[1.05, 0], [1.25, 0.049], [1.75, 0.049], [2.0, -0.06], [2.6, -0.06], [2.9, 0]] },
    ] as Slide[],
    modes: [
      { t: 0, role: 0, mode: "mid" },
      { t: 0.66, role: 0, mode: "att" },
      { t: 3.8, role: 0, mode: "mid" },
    ] as Switch[],
  },
};

const C = FOOS;

export type Game = { solo: boolean };

const plans = new Map<string, Plan>();

export function foosWindows(solo: boolean): [number, number][] {
  return [[0, planOf({ solo }).goal + C.goalSettle]];
}

function planOf(game: Game): Plan {
  const key = game.solo ? "solo" : "duel";
  let p = plans.get(key);
  if (p) return p;
  const src = game.solo ? C.solo : C.duel;
  p = { loop: src.loop, path: src.path, goal: src.goal, kicks: src.kicks, lifts: src.lifts, slides: src.slides, modes: src.modes, serve: game.solo ? { role: 0, t: src.loop } : { role: 1, t: src.loop }, scorer: src.scorer };
  plans.set(key, p);
  return p;
}

export function kicksOf(game: Game, cycle: number): { t: number; rod: number }[] {
  const f = first(cycle, game);
  return planOf(game).kicks.map((k) => ({ t: k.t, rod: rodItem(k.rod, f) }));
}

export function foosLayoutOf(s: Spot): FoosLayout {
  return layoutOf(s);
}

function first(cycle: number, game: Game): Side {
  return game.solo ? 0 : ((cycle % 2) as Side);
}

function teamOf(rodF: number): Role {
  return F.teams[rodF] as Role;
}

function rodItem(rodF: number, f: Side): number {
  return f === 0 ? rodF : 7 - rodF;
}

function rodF(rodItemK: number, f: Side): number {
  return f === 0 ? rodItemK : 7 - rodItemK;
}

function flip(p: Pt, f: Side): Pt {
  return f === 0 ? p : [-p[0], -p[1]];
}

function pathAt(path: Path, t: number): { p: Pt; moving: boolean } {
  if (t <= path[0].t) return { p: path[0].p, moving: false };
  for (let i = 1; i < path.length; i++) {
    const b = path[i];
    if (t <= b.t) {
      const a = path[i - 1];
      const u = (t - a.t) / Math.max(1e-6, b.t - a.t);
      const k = b.stop ? 1 - (1 - u) * (1 - u) : b.drag ? smooth(u) : u;
      return { p: [a.p[0] + (b.p[0] - a.p[0]) * k, a.p[1] + (b.p[1] - a.p[1]) * k], moving: Math.hypot(b.p[0] - a.p[0], b.p[1] - a.p[1]) > 1e-6 };
    }
  }
  return { p: path[path.length - 1].p, moving: false };
}

function liftWindow(path: Path, x: number, after: number): [number, number] | null {
  const P = C.pass;
  const end = path[path.length - 1].t;
  let t0: number | null = null;
  let dir = 0;
  for (let t = after; t <= end; t += P.step) {
    const a = pathAt(path, t).p[0];
    if (t0 === null) {
      if (Math.abs(a - x) < P.band) {
        t0 = t;
        dir = Math.sign(pathAt(path, t + P.step).p[0] - a) || 1;
      }
      continue;
    }
    if ((a - x) * dir >= P.past) return [t0, t];
  }
  return t0 === null ? null : [t0, end];
}

type RodState = { slide: number; spin: number };

const spins = new Map<string, Key<number>[][]>();

function spinKeys(s: Spot, game: Game): Key<number>[][] {
  const key = `${s.id}|${game.solo ? "s" : "d"}`;
  let out = spins.get(key);
  if (out) return out;
  const L = layoutOf(s);
  const p = planOf(game);
  out = L.rods.map(() => [{ t: 0, v: 0 }] as Key<number>[]);
  const K = C.kick;
  for (const k of p.kicks) {
    const sign = teamOf(k.rod) === 0 ? 1 : -1;
    out[k.rod].push({ t: k.t - K.back - 0.12, v: 0 }, { t: k.t - K.back, v: -sign * K.wind }, { t: k.t, v: 0 }, { t: k.t + K.follow, v: sign * K.through }, { t: k.t + K.follow + K.settle, v: 0 });
  }
  const P = C.pass;
  for (const l of p.lifts) {
    const w = liftWindow(p.path, L.rods[l.rod].x, l.after);
    if (!w) continue;
    const sign = teamOf(l.rod) === 0 ? -1 : 1;
    out[l.rod].push({ t: w[0] - P.up, v: 0 }, { t: w[0], v: sign * C.lift }, { t: w[1], v: sign * C.lift }, { t: w[1] + P.down, v: 0 });
  }
  for (const list of out) {
    list.sort((a, b) => a.t - b.t);
    list.push({ t: p.loop, v: 0 });
  }
  spins.set(key, out);
  return out;
}

function rodState(s: Spot, game: Game, rod: number, t: number): RodState {
  const p = planOf(game);
  const sl = p.slides.find((x) => x.rod === rod);
  const slide = sl ? eased([{ t: 0, v: 0 }, ...sl.keys.map(([tt, v]) => ({ t: tt, v })), { t: p.loop, v: 0 }], t) : 0;
  const spin = scalar(spinKeys(s, game)[rod], t);
  return { slide, spin };
}

export function rodsAt(s: Spot, game: Game, t: number, cycle: number): RodState[] {
  const f = first(cycle, game);
  const out: RodState[] = [];
  for (let k = 0; k < 8; k++) {
    const r = rodF(k, f);
    if (game.solo && teamOf(r) === 1) {
      out.push({ slide: 0, spin: 0 });
      continue;
    }
    const st = rodState(s, game, r, t);
    out.push(f === 0 ? st : { slide: -st.slide, spin: -st.spin });
  }
  return out;
}

const layouts = new Map<string, FoosLayout>();

function layoutOf(s: Spot): FoosLayout {
  let l = layouts.get(s.id);
  if (!l) {
    l = foosLayout(s.place);
    layouts.set(s.id, l);
  }
  return l;
}

function ballY(L: FoosLayout): number {
  return L.fieldY + 0.006 + C.ball;
}

function gripPoint(L: FoosLayout, k: number, slide: number): Vec3 {
  const side = F.teams[k] === 0 ? 1 : -1;
  return [L.rods[k].x, L.rodY, side * L.grip + slide];
}

function cupPoint(L: FoosLayout, side: Side): Vec3 {
  return [0, F.top + 0.012, (side === 0 ? 1 : -1) * L.cup];
}

export type BallState = { p: Vec3; o: number; cup: Side | null };

export function ballAt(s: Spot, game: Game, t: number, cycle: number): BallState {
  const L = layoutOf(s);
  const p = planOf(game);
  const f = first(cycle, game);
  const S = C.serve;
  const end = p.path[p.path.length - 1].t;
  if (t <= end) {
    const at = flip(pathAt(p.path, t).p, f);
    const over = Math.max(Math.abs(at[0]) - L.field[0], 0);
    return { p: [at[0], ballY(L), at[1]], o: 1 - smooth(clamp01(over / 0.04)), cup: null };
  }
  const server = (game.solo ? f : (1 - f)) as Side;
  const lt = p.loop;
  if (t < lt - S.appear) return { p: [0, ballY(L), 0], o: 0, cup: null };
  const cup = cupPoint(L, server);
  if (t < lt - S.grab) return { p: cup, o: smooth(clamp01((t - (lt - S.appear)) / 0.15)), cup: server };
  const hand = serveHand(L, server, t, lt);
  if (t < lt - S.drop) return { p: add(hand, [0, C.hand.hold, 0]), o: 1, cup: null };
  const release = add(serveHand(L, server, lt - S.drop, lt), [0, C.hand.hold, 0]);
  const land: Vec3 = [0, ballY(L), (server === 0 ? 1 : -1) * 0.3];
  return { p: flight(release, land, lt - S.drop, lt, t), o: 1, cup: null };
}

function serveHand(L: FoosLayout, side: Side, t: number, lt: number): Vec3 {
  const S = C.serve;
  const cup = add(cupPoint(L, side), [0, S.high, 0]);
  const over = add(cupPoint(L, side), sideDirF(side, [0, 0.03, 0.02]));
  if (t <= lt - S.grab) return cup;
  if (t <= lt - S.lift) return mixV(cup, add(cup, [0, 0.06, 0]), smooth((t - (lt - S.grab)) / (S.grab - S.lift)));
  return mixV(add(cup, [0, 0.06, 0]), add(over, [0, 0.03, 0]), smooth(clamp01((t - (lt - S.lift)) / (S.lift - S.drop))));
}

function sideDirF(side: Side, d: Vec3): Vec3 {
  return side === 0 ? [d[0], d[1], -d[2]] : [-d[0], d[1], d[2]];
}

export function goalsAt(game: Game, t: number, cycle: number, phase: "loop" | "enter" | "exit"): [number, number] {
  const p = planOf(game);
  if (phase === "enter") return [0, 0];
  if (game.solo) return [(cycle + (t >= p.goal ? 1 : 0)) % 6, 0];
  const done = (team: Role) => {
    let n = 0;
    for (let c = 0; c < cycle; c++) if (c % 2 === team) n++;
    if (cycle % 2 === team && t >= p.goal) n++;
    return n % 6;
  };
  return [done(0), done(1)];
}

type HandsAt = { L: Vec3; R: Vec3; rodL: number | null; rodR: number | null; ballR: boolean };

function modeRods(mode: Mode, role: Role): [number, number] {
  const [l, r] = C.modes[mode];
  return [C.roles[l][role], C.roles[r][role]];
}

function handTarget(L: FoosLayout, rodK: number, st: RodState): Vec3 {
  const g = gripPoint(L, rodK, st.slide);
  const up = C.hand.up;
  return [g[0] - up * Math.sin(st.spin), g[1] + up * Math.cos(st.spin), g[2]];
}

function modeAt(list: Switch[], role: Role, t: number): { from: Mode; to: Mode; k: number; t0: number } {
  const own = list.filter((x) => x.role === role);
  let cur = own[0];
  let prev = own[0];
  for (const x of own) {
    if (x.t <= t) {
      prev = cur;
      cur = x;
    }
  }
  const k = clamp01((t - cur.t) / C.hand.travel);
  return { from: prev === cur ? cur.mode : prev.mode, to: cur.mode, k, t0: cur.t };
}

export function handsOf(s: Spot, game: Game, side: Side, t: number, cycle: number): HandsAt {
  const L = layoutOf(s);
  const p = planOf(game);
  const f = first(cycle, game);
  const role = (side === f ? 0 : 1) as Role;
  const rods = rodsAt(s, game, t, cycle);
  const m = modeAt(p.modes, role, t);
  const [a0, b0] = modeRods(m.from, role);
  const [a1, b1] = modeRods(m.to, role);
  const toItem = (r: number) => rodItem(r, f);
  const at = (r: number) => handTarget(L, toItem(r), rods[toItem(r)]);
  const lerp = (x: number, y: number, k: number): Vec3 => {
    if (x === y || k >= 1) return at(y);
    if (k <= 0) return at(x);
    const q = smooth(k);
    return add(mixV(at(x), at(y), q), [0, C.hand.arc * Math.sin(Math.PI * q), 0]);
  };
  const lk = a0 === a1 ? 1 : m.k;
  const rk = b0 === b1 ? 1 : m.k;
  const Lp = lerp(a0, a1, lk);
  let Rp = lerp(b0, b1, rk);
  const rodL: number | null = lk >= 1 ? toItem(a1) : lk <= 0 ? toItem(a0) : null;
  let rodR: number | null = rk >= 1 ? toItem(b1) : rk <= 0 ? toItem(b0) : null;
  let ballR = false;
  const S = C.serve;
  const server = (game.solo ? f : (1 - f)) as Side;
  const mid = at(modeRods("mid", role)[1]);
  if (side === server && t >= p.loop - S.leave) {
    const lt = p.loop;
    const cup = add(cupPoint(L, side), [0, S.high, 0]);
    const leave = at(modeRods(modeAt(p.modes, role, lt - S.leave).to, role)[1]);
    if (t < lt - S.cup) Rp = add(mixV(leave, cup, smooth((t - (lt - S.leave)) / (S.leave - S.cup))), [0, C.hand.arc * Math.sin(Math.PI * smooth((t - (lt - S.leave)) / (S.leave - S.cup))), 0]);
    else Rp = serveHand(L, side, t, lt);
    rodR = null;
    ballR = t >= lt - S.grab && t < lt - S.drop;
  }
  const served = (game.solo ? 0 : f) as Side;
  if (side === served && t < S.back) {
    const release = serveHand(L, side, p.loop, p.loop);
    const q = smooth(t / S.back);
    Rp = add(mixV(release, mid, q), [0, C.hand.arc * Math.sin(Math.PI * q), 0]);
    rodR = null;
  }
  return { L: Lp, R: Rp, rodL, rodR, ballR };
}

function base(s: Spot, side: Side): [number, number] {
  return localOf(s, side === 0 ? s.stand : s.alt!.stand);
}

function playRoot(s: Spot, side: Side): [number, number] {
  const b = base(s, side);
  const d = sideDir(side, [0, 0, C.step]);
  return [b[0] + d[0], b[1] + d[2]];
}

function headingOf(s: Spot, side: Side): number {
  return side === 0 ? s.look : s.alt!.look;
}

function stanceBody(t: number, amount: number, shift: number): Pose {
  const S = C.stance;
  const p = calmBody(t);
  p.hips = [-shift * amount, S.hips * amount, S.back * amount];
  nudge(p, "hips", S.lean[0] * amount, 0, -shift * 0.6 * amount);
  nudge(p, "spine", S.lean[1] * amount, -shift * S.turn * 4 * amount, shift * 0.9 * amount);
  nudge(p, "chest", S.lean[2] * amount, -shift * S.turn * 4 * amount, shift * 0.6 * amount);
  nudge(p, "head", S.lean[3] * amount);
  return p;
}

function stanceFeet(amount: number): Frame["feet"] {
  const S = C.stance;
  const x = 0.105 + (S.spread - 0.105) * amount;
  return {
    L: { p: [x, ANKLE, 0.02 * amount], knee: [0.12 + (S.knee - 0.12) * amount, 0, 1] },
    R: { p: [-x, ANKLE, -0.02 * amount], knee: [-0.12 - (S.knee - 0.12) * amount, 0, 1] },
  };
}

function rel(side: Side, local: Vec3, root: [number, number]): number {
  const d = side === 0 ? local[0] - root[0] : -(local[0] - root[0]);
  return d;
}

function playFrame(s: Spot, side: Side, root: [number, number], amount: number, hands: { L: Vec3 | null; R: Vec3 | null; spinL: number; spinR: number }, look: Vec3 | null, t: number): Frame {
  const w = worldOf(s, [root[0], 0, root[1]]);
  const mid = hands.L && hands.R ? (rel(side, hands.L, root) + rel(side, hands.R, root)) / 2 : 0;
  const shift = Math.max(-C.stance.shift, Math.min(C.stance.shift, mid * 0.3));
  const f = frame(w[0], w[2], headingOf(s, side), stanceBody(t, amount, shift));
  f.feet = stanceFeet(amount);
  f.planted = true;
  const H = C.hand;
  if (hands.L) f.hands.L = { p: worldOf(s, hands.L), w: 1, elbow: H.elbowL, wrist: [H.wristL[0], H.wristL[1], H.wristL[2]], twist: -H.roll * hands.spinL * (side === 0 ? 1 : -1) };
  if (hands.R) f.hands.R = { p: worldOf(s, hands.R), w: 1, elbow: H.elbowR, wrist: [H.wristR[0], H.wristR[1], H.wristR[2]], twist: -H.roll * hands.spinR * (side === 0 ? 1 : -1) };
  if (look) f.look = { p: worldOf(s, look), w: 0.55 };
  if (side === 1) f.eyes = 1;
  return f;
}

function centerOf(L: FoosLayout, mode: Mode, role: Role, f: Side, side: Side): number {
  const [a, b] = modeRods(mode, role);
  const x = (L.rods[rodItem(a, f)].x + L.rods[rodItem(b, f)].x) / 2;
  return (side === 0 ? x : -x) * C.shuffle.share;
}

export function rootAt(s: Spot, game: Game, side: Side, t: number, cycle: number): { a: [number, number]; b: [number, number]; k: number } {
  const L = layoutOf(s);
  const p = planOf(game);
  const f = first(cycle, game);
  const role = (side === f ? 0 : 1) as Role;
  const m = modeAt(p.modes, role, t);
  const home = playRoot(s, side);
  const at = (mode: Mode): [number, number] => {
    const d = sideDir(side, [Math.max(-C.shuffle.max, Math.min(C.shuffle.max, centerOf(L, mode, role, f, side))), 0, 0]);
    return [home[0] + d[0], home[1] + d[2]];
  };
  return { a: at(m.from), b: at(m.to), k: clamp01((t - m.t0) / C.shuffle.time) };
}

function rootNow(r: { a: [number, number]; b: [number, number]; k: number }): [number, number] {
  const e = smooth(r.k);
  return [r.a[0] + (r.b[0] - r.a[0]) * e, r.a[1] + (r.b[1] - r.a[1]) * e];
}

function loopFrame(s: Spot, side: Side, t: number, cycle: number, game: Game): Frame {
  const h = handsOf(s, game, side, t, cycle);
  const rods = rodsAt(s, game, t, cycle);
  const ball = ballAt(s, game, t, cycle);
  const r = rootAt(s, game, side, t, cycle);
  const now = rootNow(r);
  const look: Vec3 = ball.o > 0.5 ? ball.p : [0, layoutOf(s).fieldY, 0];
  const g = playFrame(s, side, now, 1, { L: h.L, R: h.R, spinL: h.rodL !== null ? rods[h.rodL].spin : 0, spinR: h.rodR !== null ? rods[h.rodR].spin : 0 }, look, t);
  if (Math.hypot(r.b[0] - r.a[0], r.b[1] - r.a[1]) < 0.01 || r.k <= 0 || r.k >= 1) return g;
  g.feet = shuffleFeet(s, side, r, g);
  return g;
}

function shuffleFeet(s: Spot, side: Side, r: { a: [number, number]; b: [number, number]; k: number }, g: Frame): Frame["feet"] {
  const S = C.shuffle;
  const h = headingOf(s, side);
  const wa = worldOf(s, [r.a[0], 0, r.a[1]]);
  const wb = worldOf(s, [r.b[0], 0, r.b[1]]);
  const fa = { x: wa[0], y: wa[2], heading: h };
  const fb = { x: wb[0], y: wb[2], heading: h };
  const left = toRoot(fa, [wb[0], 0, wb[2]])[0] > 0;
  const lead: ("L" | "R")[] = left ? ["L", "R"] : ["R", "L"];
  const base = stanceFeet(1);
  const out: Frame["feet"] = {};
  lead.forEach((sd, i) => {
    const foot = base[sd]!;
    const u = clamp01(r.k * 2 - i);
    const e = smooth(u);
    const from = toWorld(fa, foot.p);
    const to = toWorld(fb, foot.p);
    const w: [number, number, number] = [from[0] + (to[0] - from[0]) * e, foot.p[1] + S.lift * Math.sin(Math.PI * u), from[2] + (to[2] - from[2]) * e];
    out[sd] = { ...foot, p: toRoot(g, w), toe: S.toe * Math.sin(Math.PI * u) };
  });
  return out;
}

function restRel(side: Side, root: [number, number], r: Vec3): Vec3 {
  return sidePoint(side, root, r);
}

const REST_L: Vec3 = [-0.2, 0.86, 0.1];
const REST_R: Vec3 = [0.2, 0.86, 0.1];

function enterFrame(s: Spot, side: Side, t: number, game: Game): Frame {
  const M = C.enterMarks;
  const home = base(s, side);
  const root = rootNow(rootAt(s, game, side, 0, 0));
  const start = handsOf(s, game, side, 0, 0);
  const L = layoutOf(s);
  const k0 = clamp01(t / M[1]);
  const e = smooth(k0);
  const r: [number, number] = [home[0] + (root[0] - home[0]) * e, home[1] + (root[1] - home[1]) * e];
  const amount = smooth(clamp01(t / (M[2] * 0.85)));
  const restL = restRel(side, r, REST_L);
  const restR = restRel(side, r, REST_R);
  const kl = smooth(clamp01((t - 0.2) / (M[2] - 0.2)));
  const Lp = add(mixV(restL, start.L, kl), [0, C.hand.arc * Math.sin(Math.PI * kl), 0]);
  let Rp: Vec3;
  if (side === 0) {
    const cup = add(cupPoint(L, side), [0, C.serve.high, 0]);
    Rp = t < M[2] ? add(mixV(restR, cup, kl), [0, C.hand.arc * Math.sin(Math.PI * kl), 0]) : serveHand(L, side, t, C.enter);
  } else Rp = add(mixV(restR, start.R, kl), [0, C.hand.arc * Math.sin(Math.PI * kl), 0]);
  const fa = playFrame(s, side, home, 0, { L: null, R: null, spinL: 0, spinR: 0 }, null, t);
  const fb = playFrame(s, side, root, amount, { L: null, R: null, spinL: 0, spinR: 0 }, null, t);
  const f = step(fa, fb, k0);
  const g = playFrame(s, side, r, amount, { L: Lp, R: Rp, spinL: 0, spinR: 0 }, [0, L.fieldY, 0], t);
  g.body = f.body;
  g.feet = f.feet;
  g.x = f.x;
  g.y = f.y;
  return g;
}

function exitFrame(s: Spot, side: Side, t: number, info: Info, game: Game): Frame {
  const home = base(s, side);
  const lt = info.stopped?.phase === "loop" ? info.stopped.t : 0;
  const root = rootNow(rootAt(s, game, side, lt, info.cycle));
  const from = handsOf(s, game, side, lt, info.cycle);
  const M = C.exitMarks;
  const k = smooth(clamp01(t / M[1]));
  const restL = restRel(side, root, REST_L);
  const restR = restRel(side, root, REST_R);
  const Lp = add(mixV(from.L, restL, k), [0, C.hand.arc * Math.sin(Math.PI * k), 0]);
  const Rp = add(mixV(from.R, restR, k), [0, C.hand.arc * Math.sin(Math.PI * k), 0]);
  const q = clamp01((t - M[1]) / (M[2] - M[1]));
  const fa = playFrame(s, side, root, 1 - k, { L: null, R: null, spinL: 0, spinR: 0 }, null, t);
  const fb = playFrame(s, side, home, 0, { L: null, R: null, spinL: 0, spinR: 0 }, null, t);
  const f = step(fa, fb, q);
  const w = 1 - smooth(q);
  if (w > 0.001) {
    const e = smooth(q);
    const r: [number, number] = [root[0] + (home[0] - root[0]) * e, root[1] + (home[1] - root[1]) * e];
    const rl = restRel(side, r, REST_L);
    const rr = restRel(side, r, REST_R);
    f.hands.L = { p: worldOf(s, q > 0 ? rl : Lp), w: q > 0 ? w : 1, elbow: C.hand.elbowL };
    f.hands.R = { p: worldOf(s, q > 0 ? rr : Rp), w: q > 0 ? w : 1, elbow: C.hand.elbowR };
  }
  if (side === 1) f.eyes = 1;
  return f;
}

function cutFrame(s: Spot, side: Side, t: number, info: Info): Frame {
  const home = base(s, side);
  const end = playFrame(s, side, home, 0, { L: null, R: null, spinL: 0, spinR: 0 }, null, t);
  if (!info.from) return end;
  const f = step({ ...info.from, held: [] }, end, t / C.exit);
  if (side === 1) f.eyes = 1;
  return f;
}

function foosFrame(game: Game) {
  return (ctx: Ctx, phase: Phase, t: number, info: Info): Frame => {
    const s = spotOf(ctx);
    const side = (ctx.robot ? 1 : 0) as Side;
    if (phase === "loop") return loopFrame(s, side, t, info.cycle, game);
    if (phase === "enter") return enterFrame(s, side, t, game);
    if (info.cut) return cutFrame(s, side, t, info);
    return exitFrame(s, side, t, info, game);
  };
}

export function foosGame(move: string | null): Game | null {
  if (move === "foosball") return { solo: true };
  if (move === "foosball.duel" || move === "foosball.robot") return { solo: false };
  return null;
}

export type FoosShown = { rods: RodState[]; ball: BallState | null; rest: number; goals: [number, number] };

function enterBall(s: Spot, t: number): BallState | null {
  const L = layoutOf(s);
  const S = C.serve;
  const lt = C.enter;
  if (t < lt - S.grab) return null;
  if (t < lt - S.drop) return { p: add(serveHand(L, 0, t, lt), [0, C.hand.hold, 0]), o: 1, cup: null };
  const release = add(serveHand(L, 0, lt - S.drop, lt), [0, C.hand.hold, 0]);
  return { p: flight(release, [0, ballY(L), 0.3], lt - S.drop, lt, t), o: 1, cup: null };
}

export function foosShown(s: Spot, st: FxState): FoosShown {
  const zero = Array.from({ length: 8 }, () => ({ slide: 0, spin: 0 }));
  const g = foosGame(st.move);
  if (!g || st.phase === "idle") return { rods: zero, ball: null, rest: 1, goals: [0, 0] };
  if (st.phase === "enter") {
    const b = enterBall(s, st.t);
    return { rods: zero, ball: b, rest: b ? 0 : 1, goals: [0, 0] };
  }
  if (st.phase === "loop") return { rods: rodsAt(s, g, st.t, st.cycle), ball: ballAt(s, g, st.t, st.cycle), rest: 0, goals: goalsAt(g, st.t, st.cycle, "loop") };
  const lt = st.stopped?.phase === "loop" ? st.stopped.t : null;
  const k = clamp01(st.t / C.exit);
  const fadeOut = 1 - smooth(clamp01(k / 0.4));
  const rods = lt !== null ? rodsAt(s, g, lt, st.cycle).map((r) => ({ slide: r.slide * fadeOut, spin: r.spin * fadeOut })) : zero;
  const b = lt !== null ? ballAt(s, g, lt, st.cycle) : null;
  const goals = lt !== null ? goalsAt(g, lt, st.cycle, "loop") : ([0, 0] as [number, number]);
  return { rods, ball: b && b.o > 0.01 ? { ...b, o: b.o * fadeOut } : null, rest: smooth(clamp01((k - 0.5) / 0.4)), goals };
}

function foosFx(live: Live) {
  const s = spot(live.id);
  const L = layoutOf(s);
  const rods = Array.from({ length: 8 }, (_, k) => live.part(`foos.rod.${k}`));
  const base = rods.map((r) => (r ? r.position.z : 0));
  const rest = live.part("foos.ball");
  const beads = [-1, 1].map((sx) => Array.from({ length: 5 }, (_, k) => live.part(`foos.score.${sx > 0 ? "east" : "west"}.${k}`)));
  const ball = new THREE.Mesh(G.sphere(C.ball, 12, 8), mat("#ffffff", { rough: 0.4 }));
  ball.name = "fx.foos.ball";
  ball.visible = false;
  live.overlay.add(ball);
  return (st: FxState) => {
    const v = foosShown(s, st);
    v.rods.forEach((r, k) => {
      const o = rods[k];
      if (!o) return;
      o.position.z = base[k] + r.slide;
      o.rotation.z = r.spin;
    });
    if (rest) fade(rest, v.rest);
    if (v.ball && v.ball.o > 0.01) {
      ball.position.set(v.ball.p[0], v.ball.p[1], v.ball.p[2]);
      fade(ball, v.ball.o);
    } else ball.visible = false;
    [v.goals[1], v.goals[0]].forEach((n, e) => {
      beads[e].forEach((b, k) => {
        if (!b) return;
        const p = L.bead(e === 0 ? -1 : 1, k, k < n);
        b.position.set(p[0], p[1], p[2]);
      });
    });
  };
}

const ALLOW = [{ body: /^hand\.[LR]$/, part: /^foos\.(grip|rod|cup|ball|side)$/ }];

function moveOf(id: string, group: MoveDef["group"], game: Game, robot: boolean): MoveDef {
  return {
    id,
    group,
    item: "foosball_table",
    held: null,
    enter: C.enter,
    loop: planOf(game).loop,
    exit: C.exit,
    facing: robot ? "item" : "pose",
    exitBlend: 0.2,
    allow: ALLOW,
    grips: ["foos.grip"],
    startAt: robot ? (s) => ({ x: s.alt!.stand.x, y: s.alt!.stand.y, heading: s.alt!.look }) : undefined,
    frame: robot ? foosFrame(game) : sighted(foosFrame(game), C.view, foosWindows(game.solo), planOf(game).loop, C.enter),
  };
}

export const FOOSBALL_KITS: Kit[] = [
  {
    kind: "foosball_table",
    moves: [moveOf("foosball", "idle_time", { solo: true }, false), moveOf("foosball.duel", "idle_time", { solo: false }, false), moveOf("foosball.robot", "robot", { solo: false }, true)],
    fx: foosFx,
  },
];

