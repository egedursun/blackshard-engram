import * as THREE from "three";
import type { Vec3 } from "../../../character/pose";
import { fxMat } from "../../../fx/glow";
import { DESK_HEIGHT } from "../../../items/furniture";
import { HACKER } from "../../../items/command/komuta";
import { restHands, rootMatrix, toRoot, toWorld, type Frame } from "../../frame";
import { palmWorld } from "../../../fx/held";
import { fk } from "../../ik";
import { smooth } from "../../sequence";
import { spot } from "../../spots";
import { forwardOf } from "../../../layout";
import { hunch, nudge } from "../../stance";
import { body, bump, clamp01, hand, held, lerp3, num, ramp, spotOf, vec } from "../kit";
import { chairNow, chairPlan, deskFrame, placeChair, DESK_SIT } from "../seat";
import type { Ctx, FxState, Info, Kit, Live, MoveDef, Phase } from "../types";
import { instanceNear, noise, overlayMesh, placeInstance, palmLocal, resetInstance, shift, sideways, type InstRef } from "./common";
import { screen } from "./screens";

export const HACK = {
  enter: DESK_SIT.enter,
  exit: DESK_SIT.exit,
  keyY: DESK_HEIGHT + 0.045,
  keyZ: 0.17,
  keyHalf: 0.05,
  keySpread: 0.07,
  keyDepth: 0.045,
  hover: 0.06,
  tap: 0.025,
  dip: 0.06,
  lean: 0.75,
  mouseY: DESK_HEIGHT + 0.075,
  towerW: HACKER.towerW,
  guard: { y: 1.176, z: HACKER.buttonZ, half: 0.06, open: -1.25 },
  button: { y: 1.205, press: 0.03 },
  disk: { top: 0.95, step: 0.04, free: 0.83, front: 0.04, pull: 0.17, depth: 0.16 },
  roll: { stop: 0.55, move: 0.55, moveBack: 0.3, open: 0.27 },
  lever: { rest: HACKER.leverTilt, pulled: 0.42 },
  visorUp: 0.06,
  lightRows: 9,
  lightCols: 4,
  turns: {
    shell_run: 3.0,
    shell_output: 3.8,
    shell_stop: 3.5,
    file_view: 3.4,
    file_create: 2.6,
    file_str_replace: 2.8,
    file_insert: 2.9,
    file_move: 2.7,
    file_delete: 3.1,
    file_open: 3.2,
    computer: 2.3,
    web_search: 3.6,
    web_fetch: 2.9,
    codex: 2.5,
  } as Record<string, number>,
  crack: 0.8,
  colors: {
    code: "#a8ecf5",
    hot: "#34d399",
    red: "#ff5f7e",
    warn: "#fbbf24",
    green: "#34d399",
    folder: "#fbbf24",
    window: "#dfe9f5",
    page: "#f4f7fb",
    dot: "#fbbf24",
    cursor: "#59d6e8",
    codex: "#8b6cff",
    off: "#0c121b",
  },
};

type Side = "L" | "R";

function M(ctx: Ctx, x: number, y: number, z: number): Vec3 {
  return spotOf(ctx).model(x, y, z);
}

function keyAt(ctx: Ctx, x: number, z: number, lift: number): Vec3 {
  return M(ctx, HACKER.userX + x, HACK.keyY + lift, z);
}

function towerX(ctx: Ctx): number {
  return spotOf(ctx).place.w / 2 - HACK.towerW / 2;
}

function keyFor(side: Side, i: number): { x: number; z: number } {
  const sx = side === "L" ? -1 : 1;
  return { x: sx * (HACK.keyHalf - 0.02 + noise(i * 7 + (side === "L" ? 1 : 5)) * HACK.keySpread), z: HACK.keyZ - HACK.keyDepth / 2 + noise(i * 13 + 3) * HACK.keyDepth };
}

const HAND_OPTS: Record<Side, { elbow: Vec3; wrist: Vec3 }> = {
  L: { elbow: [0.7, -1, -0.2], wrist: [0.15, 0, 0] },
  R: { elbow: [-0.7, -1, -0.2], wrist: [0.15, 0, 0] },
};

export function ready(ctx: Ctx, f: Frame): Frame {
  f.body = hunch(f.body, HACK.lean);
  for (const side of ["L", "R"] as const) {
    const k = keyFor(side, -1);
    f.hands[side] = hand(keyAt(ctx, k.x, k.z, HACK.hover), 1, HAND_OPTS[side]);
  }
  f.look = { p: M(ctx, HACKER.userX, HACKER.lowerY, HACKER.screenZ), w: 0.8 };
  return f;
}

export function typing(ctx: Ctx, f: Frame, t: number, from: number, to: number, rate = 6, only: Side | null = null): Frame {
  ready(ctx, f);
  const n = Math.max(2, Math.round((to - from) * rate));
  const dt = (to - from) / n;
  for (const side of ["L", "R"] as const) {
    if (only && only !== side) continue;
    const mine: number[] = [];
    for (let i = 0; i < n; i++) {
      const who: Side = (i + (noise(i * 3.7) > 0.8 ? 1 : 0)) % 2 === 0 ? "L" : "R";
      if ((only ?? who) === side) mine.push(i);
    }
    const timeOf = (i: number) => from + (i + 0.5) * dt;
    let a = -1;
    let b = -1;
    for (const i of mine) {
      if (timeOf(i) <= t) a = i;
      else if (b < 0) b = i;
    }
    const ka = keyFor(side, a);
    const kb = keyFor(side, b);
    const ta = a >= 0 ? timeOf(a) : from - dt;
    const tb = b >= 0 ? timeOf(b) : to + dt;
    const g = b < 0 ? 0 : a < 0 ? 1 : smooth((t - ta) / (tb - ta));
    const x = ka.x + (kb.x - ka.x) * g;
    const z = ka.z + (kb.z - ka.z) * g;
    const dip = Math.max(0, 1 - Math.abs(t - ta) / HACK.dip) * (a >= 0 ? 1 : 0) + Math.max(0, 1 - Math.abs(t - tb) / HACK.dip) * (b >= 0 ? 1 : 0);
    f.hands[side] = hand(keyAt(ctx, x, z, HACK.hover - HACK.tap * Math.min(1, dip)), 1, HAND_OPTS[side]);
  }
  return f;
}

function mouseHand(ctx: Ctx, f: Frame, dx: number, dz: number, click: number): Frame {
  f.hands.R = hand(M(ctx, HACKER.userX + HACKER.mouseX + dx, HACK.mouseY - 0.01 * click, HACKER.mouseZ + 0.02 + dz), 1, { elbow: [-0.7, -1, -0.2], wrist: [0.2 - 0.25 * click, 0, 0] });
  return f;
}

function blendHands(f: Frame, other: Frame, k: number): Frame {
  for (const side of ["L", "R"] as const) {
    const a = f.hands[side];
    const b = other.hands[side];
    if (!a || !b || k <= 0) continue;
    f.hands[side] = { ...a, p: lerp3(a.p, b.p, smooth(k)), elbow: lerp3(a.elbow ?? b.elbow ?? [0, -1, 0], b.elbow ?? [0, -1, 0], smooth(k)), wrist: lerp3(a.wrist ?? [0, 0, 0], b.wrist ?? [0, 0, 0], smooth(k)) };
  }
  return f;
}

function pose(ctx: Ctx, f: Frame, t: number, make: (g: Frame) => Frame): Frame {
  const g: Frame = { ...f, hands: { ...f.hands }, feet: { ...f.feet }, held: [...f.held], marks: [...f.marks] };
  void t;
  void ctx;
  return make(g);
}

function shellRun(ctx: Ctx, f: Frame, t: number): Frame {
  const L = HACK.turns.shell_run;
  typing(ctx, f, t, HACK.crack * 0.9, L - 0.15);
  const crack = bump(t, 0.05, HACK.crack, 0.25);
  if (crack > 0) {
    const push = Math.sin(clamp01(t / HACK.crack) * Math.PI * 2) * 0.035;
    const mid = body(f, [0, 0.98, 0.27 + push]);
    const side = body(f, [0.035, 0, 0]);
    const dx = side[0] - f.x;
    const dz = side[2] - f.y;
    const l = lerp3(f.hands.L!.p, mid, crack);
    const r = lerp3(f.hands.R!.p, mid, crack);
    f.hands.L = hand([l[0] + dx * crack, l[1], l[2] + dz * crack], 1, { elbow: [1, -0.6, -0.2], wrist: [0, 0, -0.6 * crack] });
    f.hands.R = hand([r[0] - dx * crack, r[1], r[2] - dz * crack], 1, { elbow: [-1, -0.6, -0.2], wrist: [0, 0, 0.6 * crack] });
  }
  return f;
}

function shellOutput(ctx: Ctx, f: Frame, t: number): Frame {
  const L = HACK.turns.shell_output;
  ready(ctx, f);
  const back = bump(t, 0, L, 2.2);
  const nod = bump(t, 1.9, 2.5) * 0.08;
  nudge(f.body, "spine", -0.3 * back);
  nudge(f.body, "chest", -0.1 * back);
  nudge(f.body, "head", 0.1 * back + nod);
  const behind = (side: Side): Vec3 => body(f, [side === "L" ? 0.1 : -0.1, 1.3, -0.16]);
  for (const side of ["L", "R"] as const) {
    const rest = f.hands[side]!;
    const p = lerp3(rest.p, behind(side), back);
    f.hands[side] = hand(p, 1, { elbow: lerp3(rest.elbow!, [side === "L" ? 1 : -1, 0.5, 0.1], back), wrist: [0.4 * back, 0, (side === "L" ? -0.6 : 0.6) * back] });
  }
  f.look = { p: M(ctx, HACKER.userX, HACKER.upperY, HACKER.screenZ), w: 0.9 };
  return f;
}

function rollShift(heading: number, id: string, r: number): { dx: number; dy: number } {
  const d = sideways(heading, r);
  if (id !== "file_move") return d;
  const f = forwardOf(heading);
  const back = (r * HACK.roll.moveBack) / HACK.roll.move;
  return { dx: d.dx - f.x * back, dy: d.dy - f.y * back };
}

function rollOf(id: string, t: number): number {
  const R = HACK.roll;
  const L = HACK.turns[id] ?? 3;
  if (id === "shell_stop") return R.stop * num(t, [[0, 0], [STOP.roll[0], 0], [STOP.roll[1], 1], [STOP.roll[2], 1], [STOP.roll[3], 0]]);
  if (id === "file_move") return R.move * num(t, [[0, 0], [0.12, 0], [0.55, 1], [2.1, 1], [2.45, 0]]);
  if (id === "file_open") return R.open * num(t, [[0, 0], [0.15, 0], [0.5, 1], [2.55, 1], [2.85, 0]]);
  void L;
  return 0;
}

export const THIGH_REST: Vec3 = [0.14, 0.71, 0.12];

function lapOf(f: Frame): Record<Side, Vec3> {
  const [x, y, z] = THIGH_REST;
  return { L: body(f, [x, y, z]), R: body(f, [-x, y, z]) };
}

export const VIA: Vec3 = [0.17, 0.94, 0.3];

export function curve(a: Vec3, v: Vec3, c: Vec3, q: number): Vec3 {
  const k = smooth(clamp01(q));
  const u = 1 - k;
  return [u * u * a[0] + 2 * u * k * v[0] + k * k * c[0], u * u * a[1] + 2 * u * k * v[1] + k * k * c[1], u * u * a[2] + 2 * u * k * v[2] + k * k * c[2]];
}

function toLap(ctx: Ctx, f: Frame, lap: Record<Side, Vec3>, k: number): Frame {
  ready(ctx, f);
  for (const side of ["L", "R"] as const) {
    const h = f.hands[side]!;
    const via = body(f, [side === "L" ? VIA[0] : -VIA[0], VIA[1], VIA[2]]);
    f.hands[side] = { ...h, p: curve(h.p, via, lap[side], k), elbow: lerp3(h.elbow!, [side === "L" ? 0.6 : -0.6, -1, -0.4], smooth(k)) };
  }
  return f;
}

function guardEdge(ctx: Ctx, open: number): Vec3 {
  const G = HACK.guard;
  const a = G.open * open;
  return [towerX(ctx), G.y + 0.03 - Math.sin(a) * 2 * G.half + 0.012, G.z - G.half + Math.cos(a) * 2 * G.half + 0.01];
}

function guardOpen(t: number): number {
  return num(t, [[0, 0], [STOP.lift[0], 0], [STOP.lift[1], 1], [STOP.close[0], 1], [STOP.close[1], 0]]);
}

export const STOP = { reachIn: [0.48, 0.65], low: 0.65, above: 0.9, edge: 1.1, lift: [1.1, 1.4], top: 1.5, press: [1.6, 1.78, 1.88], up: 1.98, close: [2.05, 2.3], back: [2.42, 2.58], reachOut: [2.58, 2.78], lean: 0.22, elbowLow: [-0.7, -0.5, -0.55] as Vec3, elbowHigh: [-0.6, 0.65, -0.45] as Vec3, roll: [0.08, 0.5, 2.62, 3.0] };

function shellStop(ctx: Ctx, f: Frame, t: number): Frame {
  const lap = lapOf(f);
  const L = HACK.turns.shell_stop;
  const P = STOP;
  toLap(ctx, f, lap, ramp(t, 0, 0.35) * (1 - ramp(t, L - 0.3, L)));
  const x = towerX(ctx);
  const G = HACK.guard;
  const low: Vec3 = [x - 0.4, 1.0, 0.42];
  const above: Vec3 = [x - 0.12, 1.34, 0.52];
  const top: Vec3 = [x, 1.36, G.z + 0.03];
  const press: Vec3 = [x, HACK.button.y, G.z];
  let p: Vec3;
  if (t < P.lift[0]) p = vec(t, [[P.low, low], [P.above, above], [P.edge, guardEdge(ctx, 0)]]);
  else if (t < P.lift[1]) p = guardEdge(ctx, guardOpen(t));
  else if (t < P.up) p = vec(t, [[P.lift[1], guardEdge(ctx, 1)], [P.top, top], [P.press[0], press], [P.press[2], press], [P.up, top]]);
  else if (t < P.close[0]) p = lerp3(top, guardEdge(ctx, 1), ramp(t, P.up, P.close[0]));
  else if (t < P.close[1]) p = guardEdge(ctx, guardOpen(t));
  else p = vec(t, [[P.close[1], guardEdge(ctx, 0)], [P.back[0], above], [P.back[1], low]]);
  const w = ramp(t, P.reachIn[0], P.reachIn[1]) * (1 - ramp(t, P.reachOut[0], P.reachOut[1]));
  const up = ramp(t, P.above - 0.1, P.edge) * (1 - ramp(t, P.close[1], P.back[1]));
  nudge(f.body, "spine", P.lean * up - 0.08 * up);
  nudge(f.body, "chest", 0.06 * up);
  const r = f.hands.R!;
  const high = ramp(t, P.above - 0.1, P.edge) * (1 - ramp(t, P.close[1], P.back[0] + 0.06));
  f.hands.R = hand(lerp3(r.p, M(ctx, p[0], p[1], p[2]), w), 1, { elbow: lerp3(lerp3(r.elbow ?? [-0.6, -1, -0.4], STOP.elbowLow, w), STOP.elbowHigh, high * w), wrist: [0.5 * w, 0, 0] });
  void up;
  f.look = { p: M(ctx, x, 1.1, 0.2), w: 0.8 * ramp(t, 0.3, 0.7) * (1 - ramp(t, 2.5, 2.9)) };
  return f;
}

function fileView(ctx: Ctx, f: Frame, t: number): Frame {
  ready(ctx, f);
  const L = HACK.turns.file_view;
  const on = bump(t, 0.1, L - 0.1, 0.5);
  const click = bump(t, 1.55, 1.75) + bump(t, 2.15, 2.3);
  const dx = vec(t, [[0, [0, 0, 0]], [0.6, [-0.03, 0, 0.02]], [1.5, [0.02, 0, -0.02]], [2.6, [0.0, 0, 0.01]], [L, [0, 0, 0]]]);
  const g = mouseHand(ctx, { ...f, hands: { ...f.hands } }, dx[0], dx[2], click);
  return blendHands(f, g, on);
}

function fileCreate(ctx: Ctx, f: Frame, t: number): Frame {
  const L = HACK.turns.file_create;
  return typing(ctx, f, t, 0.35, L - 0.1, 7);
}

function fileReplace(ctx: Ctx, f: Frame, t: number): Frame {
  const L = HACK.turns.file_str_replace;
  typing(ctx, f, t, 1.25, L - 0.15, 7);
  const back = bump(t, 0.55, 1.2, 0.3);
  if (back > 0) {
    const tap = bump((t - 0.6) % 0.13, 0, 0.1);
    const r = f.hands.R!;
    f.hands.R = hand(lerp3(r.p, keyAt(ctx, 0.17, HACK.keyZ - 0.04, HACK.hover - HACK.tap * tap), back), 1, HAND_OPTS.R);
  }
  nudge(f.body, "head", 0.04 * bump(t, 0.1, 1.2));
  return f;
}

function fileInsert(ctx: Ctx, f: Frame, t: number): Frame {
  ready(ctx, f);
  const on = bump(t, 0.1, HACK.turns.file_insert - 0.1, 0.5);
  const press = bump(t, 0.7, 2.1, 1.1);
  const drag = num(t, [[0, 0.04], [0.8, 0.04], [1.9, -0.06], [2.6, 0.04]]);
  const g = mouseHand(ctx, { ...f, hands: { ...f.hands } }, drag, 0, press);
  return blendHands(f, g, on);
}

function diskSlot(k: number): number {
  return HACK.disk.top - k * HACK.disk.step;
}

function diskPath(cycle: number, t: number): { y: number; out: number } {
  const D = HACK.disk;
  const fromY = cycle % 2 === 0 ? diskSlot(0) : D.free;
  const toY = cycle % 2 === 0 ? D.free : diskSlot(0);
  const out = bump(t, 0.95, 1.95, 0.55);
  const across = ramp(t, 1.25, 1.65);
  return { y: fromY + (toY - fromY) * across, out };
}

function fileMove(ctx: Ctx, f: Frame, t: number, cycle: number): Frame {
  const lap = lapOf(f);
  const L = HACK.turns.file_move;
  toLap(ctx, f, lap, ramp(t, 0, 0.35) * (1 - ramp(t, L - 0.35, L)));
  const x = towerX(ctx);
  const d = diskPath(cycle, t);
  const front = spotOf(ctx).place.d / 2;
  const grip: Vec3 = [x, d.y, front + HACK.disk.front + HACK.disk.pull * d.out];
  const w = bump(t, 0.6, 2.15, 1.0);
  nudge(f.body, "spine", 0.22 * w);
  nudge(f.body, "chest", 0.1 * w, 0.12 * w, 0);
  const r = f.hands.R!;
  f.hands.R = hand(lerp3(r.p, M(ctx, grip[0], grip[1], grip[2]), w), 1, { elbow: [-0.5, -1, -0.4], wrist: [0.4 * w, 0, 0] });
  f.look = { p: M(ctx, x, 0.95, front), w: 0.8 * ramp(t, 0.4, 0.8) * (1 - ramp(t, 2.0, 2.4)) };
  return f;
}

export const THROW = { grab: [0.3, 0.75], crumple: [0.8, 1.4], wind: [1.4, 1.85], fly: [1.85, 2.5] };

function fileDelete(ctx: Ctx, f: Frame, t: number): Frame {
  ready(ctx, f);
  const T = THROW;
  const reach = bump(t, 0.15, 0.95, 0.25);
  const crumple = bump(t, T.crumple[0] - 0.1, T.crumple[1] + 0.1, 0.45);
  const wind = bump(t, T.wind[0], T.fly[0] + 0.45, 0.2);
  const r = f.hands.R!;
  const l = f.hands.L!;
  const screenGrab = body(f, [-0.05, 1.12, 0.4]);
  const over = body(f, [-0.34, 1.42, 0.02]);
  let pr = lerp3(r.p, screenGrab, reach);
  pr = lerp3(pr, body(f, [-0.03, 0.98, 0.26]), crumple);
  pr = lerp3(pr, over, wind);
  const pl = lerp3(l.p, body(f, [0.04, 0.98, 0.26]), crumple);
  f.hands.R = hand(pr, 1, { elbow: lerp3([-0.7, -1, -0.2], [-1, 0.4, -0.3], wind), wrist: [0.3 * wind, 0, 0.4 * crumple] });
  f.hands.L = hand(pl, 1, { elbow: [0.9, -0.8, -0.2], wrist: [0, 0, -0.4 * crumple] });
  nudge(f.body, "chest", 0, -0.12 * wind, 0);
  const H: Frame["held"] = [];
  if (t >= T.grab[0] + 0.25 && t < T.crumple[0] + 0.25) H.push(held("file_sheet", "R", ramp(t, T.grab[0] + 0.25, T.grab[1]) * (1 - ramp(t, T.crumple[0], T.crumple[0] + 0.25)), { rot: [-0.4, 0, 0] }));
  if (t >= T.crumple[0] && t < T.fly[0]) H.push(held("paper_ball", "R", ramp(t, T.crumple[0], T.crumple[0] + 0.25)));
  if (t >= T.fly[0] && t < T.fly[1]) {
    const k = (t - T.fly[0]) / (T.fly[1] - T.fly[0]);
    const start = over;
    const end = body(f, [-0.35, 0.25, -1.1]);
    const p = lerp3(start, end, k);
    H.push(held("paper_ball", null, 1 - ramp(k, 0.55, 1), { at: [p[0], p[1] + Math.sin(Math.PI * k) * 0.35, p[2]], rot: [k * 6, 0, k * 3] }));
  }
  f.held = H;
  return f;
}

function leverLocal(angle: number): Vec3 {
  return [HACKER.leverX, DESK_HEIGHT + 0.05 + Math.cos(angle) * HACKER.leverLen, HACKER.leverZ + Math.sin(angle) * HACKER.leverLen];
}

function leverKnob(ctx: Ctx, angle: number): Vec3 {
  const p = leverLocal(angle);
  return M(ctx, p[0], p[1], p[2]);
}

function leverAngle(t: number): number {
  return HACK.lever.rest + (HACK.lever.pulled - HACK.lever.rest) * num(t, [[0, 0], [0.85, 0], [1.4, 1], [1.8, 1], [2.25, 0]]);
}

function fileOpen(ctx: Ctx, f: Frame, t: number): Frame {
  const lap = lapOf(f);
  const L = HACK.turns.file_open;
  toLap(ctx, f, lap, ramp(t, 0, 0.35) * (1 - ramp(t, L - 0.32, L)));
  const knob = leverKnob(ctx, leverAngle(t));
  const lp = leverLocal(leverAngle(t));
  const above = M(ctx, lp[0], lp[1] + 0.12, lp[2] + 0.08);
  const grip = bump(t, 0.55, 2.4, 1.3);
  const hold = bump(t, 0.7, 2.25, 1.1);
  const r = f.hands.R!;
  const target = lerp3(above, [knob[0], knob[1] + 0.035, knob[2]], hold);
  f.hands.R = hand(lerp3(r.p, target, grip), 1, { elbow: [-0.6, -1, -0.3], wrist: [0.6 * grip, 0, 0] });
  nudge(f.body, "spine", -0.05 * bump(t, 1.0, 1.8));
  f.look = { p: M(ctx, HACKER.userX, HACKER.lowerY, HACKER.screenZ), w: 0.8 };
  return f;
}

function headFront(f: Frame, forward: number, up: number): Vec3 {
  const sk = fk(f.body);
  const p = new THREE.Vector3(0, HEAD_FACE.y + up, HEAD_FACE.z + forward).applyMatrix4(sk.head);
  return toWorld(f, [p.x, p.y, p.z]);
}

export const HEAD_FACE = { y: 0.135, z: 0.146 };

export const VR = { pick: [0.15, 0.55], lift: [0.55, 0.95], click: 0.38 };

function computer(ctx: Ctx, f: Frame, t: number, cycle: number): Frame {
  ready(ctx, f);
  const L = HACK.turns.computer;
  const visor = M(ctx, HACKER.visorX, DESK_HEIGHT + HACK.visorUp, HACKER.visorZ);
  const air = (side: Side, k: number): Vec3 => {
    const sx = side === "L" ? 1 : -1;
    const tap = bump((t + (side === "L" ? 0 : VR.click / 2)) % VR.click, 0, VR.click * 0.6);
    return body(f, [sx * (0.16 + 0.05 * Math.sin(t * 2.1 + k)), 1.02 + 0.06 * Math.sin(t * 1.7 + k * 2), 0.3 + 0.06 * tap]);
  };
  const wearing = cycle > 0 || t >= VR.lift[1];
  const airL = air("L", 0);
  const airR = air("R", 1);
  if (cycle === 0 && t < VR.lift[1] + 0.35) {
    const face = headFront(f, 0.02, 0);
    const toVisor = bump(t, 0.0, VR.pick[1] + 0.05, 0.2);
    const toFace = bump(t, VR.pick[1] - 0.05, VR.lift[1] + 0.3, 0.3);
    const lp = f.hands.L!.p;
    let pl = lerp3(lp, visor, toVisor);
    pl = lerp3(pl, lerp3(face, body(f, [0.09, 0, 0]), 0).map((v, i) => (i === 0 ? v : v)) as Vec3, toFace);
    const settle = ramp(t, VR.lift[1], VR.lift[1] + 0.35);
    pl = lerp3(pl, airL, settle);
    f.hands.L = hand(pl, 1, { elbow: [0.8, -1, -0.2], wrist: [0.3 * toFace, 0, 0] });
    const pr = lerp3(lerp3(f.hands.R!.p, body(f, [-0.09, 0, 0]).map((v, i) => (i === 1 ? face[1] : i === 0 ? face[0] + (v - f.x) : face[2] + (v - f.y))) as Vec3, toFace), airR, settle);
    f.hands.R = hand(pr, 1, { elbow: [-0.8, -1, -0.2] });
  } else {
    f.hands.L = hand(airL, 1, { elbow: [0.8, -1, -0.2], wrist: [-0.3, 0, -0.2] });
    f.hands.R = hand(airR, 1, { elbow: [-0.8, -1, -0.2], wrist: [-0.3, 0, 0.2] });
  }
  void wearing;
  nudge(f.body, "head", 0, 0.12 * Math.sin((t / L) * Math.PI * 2), 0);
  f.look = null;
  return f;
}

function webSearch(ctx: Ctx, f: Frame, t: number): Frame {
  const L = HACK.turns.web_search;
  typing(ctx, f, t, 0.15, 1.2, 8);
  const watch = bump(t, 1.2, L - 0.05, 1.6);
  const rest = { ...f, hands: { ...f.hands } };
  for (const side of ["L", "R"] as const) rest.hands[side] = hand(keyAt(ctx, side === "L" ? -0.2 : 0.2, HACK.keyZ + 0.09, HACK.hover - 0.01), 1, HAND_OPTS[side]);
  blendHands(f, rest, watch);
  nudge(f.body, "spine", -0.12 * watch);
  f.look = { p: M(ctx, HACKER.userX, lerp3([0, HACKER.upperY, 0], [0, HACKER.lowerY + 0.05, 0], ramp(t, 2.2, 2.8))[1], HACKER.screenZ), w: 0.85 };
  return f;
}

function webFetch(ctx: Ctx, f: Frame, t: number): Frame {
  ready(ctx, f);
  const point = bump(t, 0.2, 1.3, 0.45);
  const r = f.hands.R!;
  f.hands.R = hand(lerp3(r.p, body(f, [-0.12, 1.3, 0.42]), point), 1, { elbow: [-0.6, -1, -0.4], wrist: [-0.2 * point, 0, 0] });
  f.look = { p: M(ctx, HACKER.userX + 0.25, lerp3([0, HACKER.upperY, 0], [0, HACKER.lowerY, 0], ramp(t, 1.2, 1.9))[1], HACKER.screenZ), w: 0.85 };
  return f;
}

function codex(ctx: Ctx, f: Frame, t: number): Frame {
  const L = HACK.turns.codex;
  typing(ctx, f, t, 0.2, L - 0.2, 2.4, "L");
  const scroll = Math.sin((t / L) * Math.PI * 2) * 0.015;
  const click = bump(t, 1.3, 1.45);
  mouseHand(ctx, f, 0, scroll, click);
  nudge(f.body, "head", 0.05 * bump(t, 0.4, 1.0) + 0.05 * bump(t, 1.6, 2.2));
  return f;
}

type Work = (ctx: Ctx, f: Frame, t: number, cycle: number) => Frame;

const WORK: Record<string, Work> = {
  shell_run: shellRun,
  shell_output: shellOutput,
  shell_stop: shellStop,
  file_view: fileView,
  file_create: fileCreate,
  file_str_replace: fileReplace,
  file_insert: fileInsert,
  file_move: fileMove,
  file_delete: fileDelete,
  file_open: fileOpen,
  computer,
  web_search: webSearch,
  web_fetch: webFetch,
  codex,
};

export const ROLL_CUT = [0.28, 1.0];

function rollAt(id: string, phase: Phase | "idle", t: number, exit: number, cut: boolean, stopped: { phase: Phase; t: number } | null): number {
  if (phase === "loop") return rollOf(id, t);
  if (phase !== "exit" || !stopped || stopped.phase !== "loop") return 0;
  const r0 = rollOf(id, stopped.t);
  const k = t / exit;
  if (cut) return r0 * (1 - smooth((k - ROLL_CUT[0]) / (ROLL_CUT[1] - ROLL_CUT[0])));
  return r0 * (1 - smooth(k / DESK_SIT.leave.rise));
}

export const EXIT_BLENDS: Record<string, number> = { shell_output: 0.2, computer: 0.2, file_delete: 0.2 };

export const GRIPS: Record<string, RegExp> = { file_move: /^server\.disk$/, file_open: /^lever\.(knob|arm)$/, shell_stop: /^server\.(guard|button)$/, computer: /^(vr\.visor|glow\.vr)$/ };

function hackerMove(id: string): MoveDef {
  const loop = HACK.turns[id];
  const work = WORK[id];
  return {
    id,
    group: "tool",
    item: "hacker_station",
    held: null,
    enter: HACK.enter,
    loop,
    exit: HACK.exit,
    exitBlend: EXIT_BLENDS[id] ?? DESK_SIT.blend,
    facing: "pose",
    allow: [{ body: /^(hips|thigh)/, part: /^chair\.(cushion|seat)$/ }, ...(GRIPS[id] ? [{ body: /^hand/, part: GRIPS[id] }] : [])],
    frame(ctx: Ctx, phase: Phase, t: number, info: Info) {
      const s = spotOf(ctx);
      const plan = chairPlan(s);
      const f = deskFrame(s, plan, phase, t, HACK.enter, HACK.exit, info, (g, lt) => {
        const d = rollShift(plan.work.heading, id, rollOf(id, phase === "loop" ? lt : 0));
        return work(ctx, shift(g, d.dx, d.dy), lt, phase === "loop" ? info.cycle : 0);
      });
      if (phase === "loop") tuck(f, id, t);
      if (phase === "exit") {
        const d = rollShift(plan.work.heading, id, rollAt(id, phase, t, HACK.exit, info.cut, info.stopped));
        shift(f, d.dx, d.dy);
        unwind(f, info, t / HACK.exit);
      }
      return f;
    },
  };
}

export const TUCK = { lift: 0.06, window: 0.12, full: 0.1, open: 0.07 };

function tuck(f: Frame, id: string, t: number): void {
  const k = clamp01(Math.abs(rollOf(id, t + TUCK.window) - rollOf(id, t - TUCK.window)) / TUCK.full) * ramp(t, 0, TUCK.open);
  if (k <= 0) return;
  for (const side of ["L", "R"] as const) {
    const foot = f.feet[side];
    if (foot) f.feet[side] = { ...foot, p: [foot.p[0], foot.p[1] + TUCK.lift * smooth(k), foot.p[2] - 0.04 * smooth(k)] };
  }
}

export const UNWIND = { cut: 0.42, exit: 0.2, high: 1.15, highVia: [0.5, 1.2, 0.5] as Vec3 };

function unwind(f: Frame, info: Info, k: number): void {
  const from = info.from;
  if (!from || !info.stopped || info.stopped.phase !== "loop") return;
  const span = info.cut ? UNWIND.cut : UNWIND.exit;
  if (k >= span) return;
  const rest = restHands(f);
  for (const side of ["L", "R"] as const) {
    const a = from.hands[side];
    if (!a) continue;
    const c = f.hands[side] ?? rest[side];
    const end = f.hands[side] ? lerp3(rest[side].p, c.p, clamp01(c.w)) : rest[side].p;
    const dh = f.body.hips[1] - from.body.hips[1];
    const local = toRoot(from, a.p);
    const start = toWorld(f, [local[0], local[1] + dh, local[2]]);
    const high = local[1] > UNWIND.high;
    const v = high ? UNWIND.highVia : VIA;
    const via = body(f, [side === "L" ? v[0] : -v[0], v[1] + dh, v[2]]);
    f.hands[side] = { p: curve(start, via, end, k / span), w: 1, elbow: lerp3(a.elbow ?? [0, -1, 0], c.elbow ?? [side === "L" ? 0.45 : -0.45, -1, -0.35], smooth(k / span)), wrist: lerp3(a.wrist ?? [0, 0, 0], c.wrist ?? [0, 0, 0], smooth(k / span)) };
  }
}

export const HACKER_IDS = Object.keys(HACK.turns);

export const HACKER_MOVES: MoveDef[] = HACKER_IDS.map(hackerMove);

type Lights = { meshes: THREE.Mesh[]; rows: THREE.Mesh[] };

export const DARK = { out: 0.025, fade: 0.14, back: 0.85, backStep: 0.05, backFade: 0.16 };

export function rowDark(t: number, r: number): number {
  const L = HACK.turns.shell_stop;
  const D = DARK;
  const a = STOP.press[0] + 0.1 + (HACK.lightRows - 1 - r) * D.out;
  const b = L - D.back + r * D.backStep;
  return ramp(t, a, a + D.fade) * (1 - ramp(t, b, b + D.backFade));
}

function serverLights(live: Live): Lights {
  const tx = live.place.w / 2 - HACK.towerW / 2;
  const d2 = live.place.d / 2;
  const meshes: THREE.Mesh[] = [];
  const geo = new THREE.BoxGeometry(0.032, 0.014, 0.004);
  for (let r = 0; r < HACK.lightRows; r++)
    for (let c = 0; c < HACK.lightCols; c++) {
      const m = overlayMesh(live.overlay, geo, fxMat("#59d6e8", 0), "fx.server.wave");
      m.position.set(tx - 0.075 + c * 0.05, 0.26 + r * 0.075, d2 - 0.001);
      meshes.push(m);
    }
  const rows: THREE.Mesh[] = [];
  for (let r = 0; r < HACK.lightRows; r++) {
    const m = overlayMesh(live.overlay, new THREE.BoxGeometry(HACK.towerW - 0.08, 0.062, 0.003), new THREE.MeshStandardMaterial({ color: HACK.colors.off, roughness: 0.6, transparent: true, opacity: 0.96 }), "fx.server.off");
    m.visible = false;
    m.position.set(tx, 0.2725 + r * 0.075, d2 + 0.0005);
    rows.push(m);
  }
  return { meshes, rows };
}

function hackerFx(live: Live) {
  const lights = serverLights(live);
  const lower = screen(live.overlay, HACKER.lowerY, "lower");
  const upper = screen(live.overlay, HACKER.upperY, "upper");
  const guard = live.part("server.guard") as THREE.Mesh | null;
  const guardBase = guard ? guard.position.clone() : null;
  const button = live.part("server.button") as THREE.Mesh | null;
  const buttonBase = button ? button.position.clone() : null;
  const buttonMat = button ? (button.material as THREE.MeshStandardMaterial) : null;
  const guardOpacity = guard ? (guard.material as THREE.MeshStandardMaterial).opacity : 0.38;
  const ringMat = fxMat(HACK.colors.red, 2.6, 1);
  ringMat.transparent = true;
  const alarm = overlayMesh(live.overlay, new THREE.TorusGeometry(0.06, 0.007, 8, 32), ringMat, "fx.server.alarm");
  alarm.rotation.x = Math.PI / 2;
  if (buttonBase) alarm.position.set(buttonBase.x, buttonBase.y + 0.02, buttonBase.z);
  const lever = live.part("lever");
  const visor = live.parts("vr.visor").concat(live.parts("glow.vr"));
  const tx = live.place.w / 2 - HACK.towerW / 2;
  const d2 = live.place.d / 2;
  const disk: InstRef | null = instanceNear(live, "server.disk", [tx, diskSlot(0), d2 - 0.004]);
  const slot = overlayMesh(live.overlay, new THREE.BoxGeometry(0.2, 0.022, 0.01), fxMat("#0c121b", 0.1), "fx.server.slot");
  slot.position.set(tx, HACK.disk.free, d2 - 0.002);
  const caddy = new THREE.Group();
  caddy.name = "fx.disk";
  caddy.visible = false;
  live.overlay.add(caddy);
  const shell = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.024, HACK.disk.depth), new THREE.MeshStandardMaterial({ color: "#1f2633", roughness: 0.45, metalness: 0.3 }));
  shell.name = "fx.disk.body";
  shell.position.z = -HACK.disk.depth / 2;
  const ledMat = fxMat(HACK.colors.cursor, 2.4);
  const led = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.007, 0.004), ledMat);
  led.name = "fx.disk.led";
  led.position.set(0, 0, 0.006);
  const rail = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.006, HACK.disk.depth), fxMat(HACK.colors.cursor, 1.6));
  rail.name = "fx.disk.rail";
  const rail2 = rail.clone();
  rail.position.set(-0.097, 0.009, -HACK.disk.depth / 2);
  rail2.position.set(0.097, 0.009, -HACK.disk.depth / 2);
  for (const m of [shell, led, rail, rail2]) {
    m.castShadow = false;
    caddy.add(m);
  }
  const ring = overlayMesh(live.overlay, new THREE.TorusGeometry(0.03, 0.004, 8, 24), fxMat(HACK.colors.cursor, 2), "fx.cursor");
  const ring2 = overlayMesh(live.overlay, new THREE.TorusGeometry(0.03, 0.004, 8, 24), fxMat(HACK.colors.cursor, 2), "fx.cursor");
  const goggles = vrSet(live.overlay);
  let plan: ReturnType<typeof chairPlan> | null = null;
  return (st: FxState) => {
    if (!plan) plan = chairPlan(spot(live.id));
    const id = st.move ?? "";
    const loop = st.phase === "loop";
    const t = st.t;
    const chair = chairNow(plan, st, HACK.enter, HACK.exit);
    const roll = rollAt(id, st.phase, t, HACK.exit, st.cut, st.stopped);
    const d = rollShift(plan.work.heading, id, roll);
    placeChair(live, 0, { x: chair.x + d.dx, y: chair.y + d.dy, heading: chair.heading });
    const stopping = id === "shell_stop" && loop;
    let dark = 0;
    lights.rows.forEach((m, r) => {
      const k = stopping ? rowDark(t, r) : 0;
      dark = Math.max(dark, k);
      m.visible = k > 0.01;
      (m.material as THREE.MeshStandardMaterial).opacity = 0.96 * k;
    });
    lights.meshes.forEach((m, i) => {
      const r = Math.floor(i / HACK.lightCols);
      const wave = loop && (id === "shell_run" || id === "codex") ? Math.max(0, Math.sin(t * 6 - r * 0.7)) : 0;
      (m.material as THREE.MeshStandardMaterial).emissiveIntensity = 2.4 * wave;
      m.visible = wave > 0.02 && dark < 0.01;
    });
    if (guard && guardBase) {
      const a = stopping ? HACK.guard.open * guardOpen(t) : 0;
      const hz = guardBase.z - HACK.guard.half;
      const hy = guardBase.y + 0.03;
      const dz = guardBase.z - hz;
      const dy = guardBase.y - hy;
      guard.rotation.x = a;
      const gm = guard.material as THREE.MeshStandardMaterial;
      const lift = stopping ? guardOpen(t) : 0;
      gm.opacity = guardOpacity + (0.7 - guardOpacity) * lift;
      gm.emissive.set(HACK.colors.warn);
      gm.emissiveIntensity = 0.9 * lift;
      guard.position.set(guardBase.x, hy + dy * Math.cos(a) - dz * Math.sin(a), hz + dy * Math.sin(a) + dz * Math.cos(a));
    }
    if (button && buttonBase && buttonMat) {
      const slam = stopping ? bump(t, STOP.press[0] + 0.08, STOP.press[2] + 0.1, 0.12) : 0;
      button.position.y = buttonBase.y - 0.02 * slam;
      const flash = stopping ? bump(t, STOP.press[0] + 0.1, STOP.press[2] + 0.4, 0.1) : 0;
      alarm.visible = flash > 0.02;
      ringMat.opacity = flash;
      alarm.scale.setScalar(1 + 0.8 * (stopping ? ramp(t, STOP.press[0] + 0.1, STOP.press[2] + 0.4) : 0));
      buttonMat.emissiveIntensity = 0.25 + 2.5 * (stopping ? bump(t, STOP.press[0] + 0.08, STOP.close[1], 0.4) : 0);
    }
    if (lever) lever.rotation.x = id === "file_open" && loop ? leverAngle(t) : HACKER.leverTilt;
    const wearing = id === "computer" && loop && (st.cycle > 0 || t >= VR.pick[0] + 0.25);
    for (const v of visor) v.visible = !wearing;
    placeGoggles(goggles, live, st, wearing);
    slot.visible = id === "file_move" && st.phase !== "idle";
    caddy.visible = false;
    if (id === "file_move" && loop && disk) {
      const p = diskPath(st.cycle, t);
      placeInstance(disk, [tx, p.y, d2 - 0.004 + HACK.disk.pull * p.out]);
      caddy.visible = true;
      caddy.position.set(tx, p.y, d2 - 0.004 + HACK.disk.pull * p.out);
      ledMat.emissiveIntensity = 1.2 + 1.8 * p.out + 0.6 * Math.max(0, Math.sin(t * 14));
      slot.position.y = st.cycle % 2 === 0 ? HACK.disk.free : diskSlot(0);
    } else if (id === "file_move" && st.phase === "exit" && disk && st.stopped && st.stopped.phase === "loop") {
      const p = diskPath(st.cycle, st.stopped.t);
      const target = p.y > (diskSlot(0) + HACK.disk.free) / 2 ? diskSlot(0) : HACK.disk.free;
      const k = smooth(clamp01(st.k * 2));
      placeInstance(disk, [tx, p.y + (target - p.y) * k, d2 - 0.004 + HACK.disk.pull * p.out * (1 - k)]);
      caddy.visible = k < 0.999;
      caddy.position.set(tx, p.y + (target - p.y) * k, d2 - 0.004 + HACK.disk.pull * p.out * (1 - k));
      ledMat.emissiveIntensity = 2.4 * (1 - k);
    } else resetInstance(disk);
    drawScreens(lower, upper, id, st, live);
    const hands = palmLocal(live, st.actor, "L");
    const handsR = palmLocal(live, st.actor, "R");
    const vrOn = id === "computer" && loop && (st.cycle > 0 || t >= VR.lift[1]);
    ring.visible = vrOn && !!hands;
    ring2.visible = vrOn && !!handsR;
    if (vrOn && hands && handsR) {
      const place = (m: THREE.Mesh, p: Vec3, row: number) => {
        m.position.set(HACKER.userX + (p[0] - HACKER.userX) * 2.2, (row ? HACKER.upperY : HACKER.lowerY) + (p[1] - 1.0) * 1.4, HACKER.screenZ + 0.01);
      };
      place(ring, hands, 0);
      place(ring2, handsR, 1);
    }
  };
}

export const VR_SET = { visor: [0.22, 0.08, 0.085] as Vec3, face: [0, 0.135, 0.17] as Vec3, band: { w: 0.31, d: 0.3, t: 0.012, h: 0.028, r: 0.035, y: 0.15, z: -0.004 }, hang: -1.25, hold: [0.02, -0.03, 0.06] as Vec3 };

type Goggles = { root: THREE.Group; strap: THREE.Group; glow: THREE.MeshStandardMaterial };

function roundRect(w: number, d: number, r: number): THREE.Shape {
  const s = new THREE.Shape();
  const x = w / 2;
  const z = d / 2;
  s.moveTo(-x + r, -z);
  s.lineTo(x - r, -z);
  s.quadraticCurveTo(x, -z, x, -z + r);
  s.lineTo(x, z - r);
  s.quadraticCurveTo(x, z, x - r, z);
  s.lineTo(-x + r, z);
  s.quadraticCurveTo(-x, z, -x, z - r);
  s.lineTo(-x, -z + r);
  s.quadraticCurveTo(-x, -z, -x + r, -z);
  return s;
}

function vrSet(parent: THREE.Object3D): Goggles {
  const B = VR_SET.band;
  const root = new THREE.Group();
  root.name = "fx.vr";
  root.visible = false;
  parent.add(root);
  const dark = new THREE.MeshStandardMaterial({ color: "#1f2633", roughness: 0.4 });
  const visor = new THREE.Mesh(new THREE.BoxGeometry(...VR_SET.visor), dark);
  visor.name = "fx.vr.visor";
  visor.position.set(...VR_SET.face);
  const glow = fxMat(HACK.colors.cursor, 2.2);
  const strip = new THREE.Mesh(new THREE.BoxGeometry(VR_SET.visor[0] - 0.04, 0.014, 0.004), glow);
  strip.name = "fx.vr.glow";
  strip.position.set(VR_SET.face[0], VR_SET.face[1] + 0.006, VR_SET.face[2] + VR_SET.visor[2] / 2 + 0.002);
  const outer = roundRect(B.w + B.t * 2, B.d + B.t * 2, B.r + B.t);
  outer.holes.push(roundRect(B.w, B.d, B.r));
  const geo = new THREE.ExtrudeGeometry(outer, { depth: B.h, bevelEnabled: false, curveSegments: 6 });
  geo.rotateX(Math.PI / 2);
  geo.translate(0, B.h / 2, 0);
  const strap = new THREE.Group();
  strap.name = "fx.vr.strap";
  strap.position.set(0, B.y, VR_SET.face[2] - VR_SET.visor[2] / 2);
  const band = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: "#2a3142", roughness: 0.7 }));
  band.name = "fx.vr.band";
  band.position.set(0, 0, B.z - (VR_SET.face[2] - VR_SET.visor[2] / 2));
  strap.add(band);
  for (const m of [visor, strip, band]) m.castShadow = false;
  root.add(visor, strip, strap);
  return { root, strap, glow };
}

const goggleTmp = { head: new THREE.Matrix4(), hand: new THREE.Matrix4(), holder: new THREE.Matrix4(), q1: new THREE.Quaternion(), q2: new THREE.Quaternion(), p1: new THREE.Vector3(), p2: new THREE.Vector3(), s: new THREE.Vector3() };

function placeGoggles(g: Goggles, live: Live, st: FxState, wearing: boolean): void {
  const a = st.actor;
  g.root.visible = wearing && !!a;
  if (!g.root.visible || !a) return;
  const T = goggleTmp;
  const t = st.t;
  const on = st.cycle > 0 ? 1 : ramp(t, VR.lift[0] + 0.1, VR.lift[1]);
  T.head.multiplyMatrices(rootMatrix(a.x, a.y, a.heading, a.rootY), a.skeleton.head);
  const palm = palmWorld(a, "L");
  const carry = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(-0.35, a.heading, 0, "YXZ"));
  const offset = new THREE.Vector3(VR_SET.hold[0] - VR_SET.face[0], VR_SET.hold[1] - VR_SET.face[1], VR_SET.hold[2] - VR_SET.face[2]).applyMatrix4(carry);
  carry.setPosition(palm.x + offset.x, palm.y + offset.y, palm.z + offset.z);
  T.head.decompose(T.p1, T.q1, T.s);
  carry.decompose(T.p2, T.q2, T.s);
  T.p2.lerp(T.p1, smooth(on));
  T.q2.slerp(T.q1, smooth(on));
  const world = new THREE.Matrix4().compose(T.p2, T.q2, new THREE.Vector3(1, 1, 1));
  T.holder.makeRotationY(live.place.yaw).setPosition(live.place.x, 0, live.place.z);
  const local = T.holder.clone().invert().multiply(world);
  local.decompose(g.root.position, g.root.quaternion, g.root.scale);
  g.strap.rotation.x = VR_SET.hang * (1 - smooth(on));
  g.glow.emissiveIntensity = 1.2 + 1.4 * smooth(on);
}

function lines(sc: ReturnType<typeof screen>, count: number, top: number, step: number, seed: number, color: string, shown: number, x0 = -0.62, maxW = 0.7, opacity = 1): void {
  for (let i = 0; i < count; i++) {
    const vis = clamp01(shown - i);
    if (vis <= 0) continue;
    const indent = Math.floor(noise(seed + i * 3) * 4) * 0.05;
    const w = (0.12 + noise(seed + i * 7) * maxW) * vis;
    sc.bar(x0 + indent + w / 2, top - i * step, w, 0.016, color, opacity);
  }
}

function drawScreens(lower: ReturnType<typeof screen>, upper: ReturnType<typeof screen>, id: string, st: FxState, live: Live): void {
  const C = HACK.colors;
  const loop = st.phase === "loop";
  const t = st.t;
  const L = HACK.turns[id] ?? 3;
  const fadeIn = loop ? ramp(t, 0, 0.25) * (1 - ramp(t, L - 0.2, L)) : 0;
  lower.begin(0);
  upper.begin(0);
  void live;
  if (!loop) {
    lower.end();
    upper.end();
    return;
  }
  const H = lower.h / 2 - 0.04;
  switch (id) {
    case "shell_run": {
      lower.begin(1);
      const n = (t / L) * 16;
      const scroll = Math.max(0, n - 12) * 0.026;
      for (let i = 0; i < 16; i++) {
        const vis = clamp01(n - i);
        if (vis <= 0) continue;
        const y = H - 0.02 - i * 0.026 + scroll;
        if (y > H || y < -H) continue;
        const w = (0.1 + noise(i * 5 + st.cycle * 31) * 0.55) * vis;
        lower.bar(-0.68 + w / 2, y, w, 0.016, i % 5 === 4 ? C.hot : C.code);
      }
      break;
    }
    case "shell_output": {
      upper.begin(1);
      const off = (t / L) * 0.36;
      for (let i = 0; i < 22; i++) {
        const y = H - 0.02 - i * 0.026 + (off % 0.026) + 0.026;
        if (y > H || y < -H) continue;
        const row = i + Math.floor(off / 0.026) + st.cycle * 14;
        const w = 0.12 + noise(row * 3.3) * 0.9;
        upper.bar(-0.7 + w / 2, y, w, 0.016, noise(row) > 0.85 ? C.hot : C.code, 0.9);
      }
      break;
    }
    case "shell_stop": {
      lower.begin(1);
      const red = bump(t, 1.5, L - 0.3, 0.5);
      lower.bar(0, 0, 0.5 * red + 0.001, 0.1, C.red, red, 2);
      lines(lower, 10, H - 0.02, 0.026, 4 + st.cycle, C.code, 10, -0.68, 0.5, 1 - red * 0.8);
      break;
    }
    case "file_view": {
      lower.begin(1);
      const grow = ramp(t, 0.2, 1.4);
      const pick = ramp(t, 1.65, 2.4) * (1 - ramp(t, L - 0.35, L - 0.05));
      lower.bar(-0.6, 0.12, 0.08, 0.05, C.folder, fadeIn);
      for (let i = 0; i < 5; i++) {
        const k = clamp01(grow * 5 - i);
        if (k <= 0) continue;
        const y = 0.12 - (i + 1) * 0.055;
        lower.bar(-0.6, 0.12 - (i + 0.5) * 0.055, 0.006, 0.055 * k, C.code, fadeIn);
        lower.bar(-0.56 + 0.05 * k, y, 0.08 * k, 0.004, C.code, fadeIn);
        const sel = i === 2 ? pick : 0;
        lower.bar(-0.44 + 0.1 * sel, y + 0.04 * sel, 0.07 + 0.5 * sel, 0.045 + 0.25 * sel, i === 2 ? C.window : C.folder, k * fadeIn, i === 2 ? 1.2 + sel : 1.5);
      }
      break;
    }
    case "file_create": {
      lower.begin(1);
      const open = ramp(t, 0, 0.35);
      lower.bar(0, 0, 0.9 * open, 0.36 * open, C.window, 0.18 * fadeIn, 0.6);
      lower.bar(0, 0.165 * open, 0.9 * open, 0.03, C.cursor, fadeIn);
      const n = ramp(t, 0.35, L - 0.15) * 9;
      lines(lower, 9, 0.12, 0.03, 17 + st.cycle * 11, C.code, n, -0.4, 0.55, fadeIn);
      break;
    }
    case "file_str_replace": {
      lower.begin(1);
      lines(lower, 4, 0.14, 0.03, 61, C.code, 4, -0.5, 0.5);
      const blink = t < 1.0 ? (Math.sin(t * 22) > 0 ? 1 : 0.4) : 1 - ramp(t, 1.0, 1.25);
      const shrink = 1 - ramp(t, 1.0, 1.25);
      lower.bar(-0.5 + 0.22 * shrink, 0.02, 0.44 * shrink + 0.001, 0.016, C.red, blink * (1 - ramp(t, 1.05, 1.25)));
      const typed = ramp(t, 1.3, L - 0.2);
      lower.bar(-0.5 + 0.25 * typed, 0.02, 0.5 * typed + 0.001, 0.016, C.green, typed > 0 ? fadeIn : 0);
      lines(lower, 4, -0.02, 0.03, 71, C.code, 4, -0.5, 0.5);
      break;
    }
    case "file_insert": {
      lower.begin(1);
      const slide = ramp(t, 0.8, 1.9);
      const gap = ramp(t, 0.6, 1.2) * 0.07 * (1 - ramp(t, L - 0.4, L - 0.05));
      lines(lower, 4, 0.14, 0.03, 81, C.code, 4, -0.6, 0.5);
      lines(lower, 4, 0.02 - gap, 0.03, 91, C.code, 4, -0.6, 0.5);
      lower.bar(0.62 - 0.95 * slide, 0.045 - gap / 2 + 0.02, 0.36, 0.05, C.hot, fadeIn * (1 - ramp(t, L - 0.4, L - 0.05)), 1.2);
      lower.bar(0.62, 0, 0.003, 0.36, C.code, 0.6);
      break;
    }
    case "file_move": {
      lower.begin(1);
      const p = diskPath(st.cycle, t);
      const from = st.cycle % 2 === 0 ? -0.35 : 0.35;
      const to = -from;
      const k = ramp(t, 1.5, 1.9);
      lower.bar(-0.35, -0.02, 0.4, 0.26, C.window, 0.12, 0.5);
      lower.bar(0.35, -0.02, 0.4, 0.26, C.window, 0.12, 0.5);
      lower.bar(from + (to - from) * k, 0.02, 0.09, 0.07, C.folder, 1, 1.4 + 1.5 * bump(t, 1.8, 2.3));
      void p;
      break;
    }
    case "file_delete": {
      lower.begin(1);
      const pulled = ramp(t, 0.35, 0.75);
      lines(lower, 8, 0.15, 0.03, 101, C.code, 8, -0.6, 0.4);
      lower.bar(0.25, 0.0 + 0.1 * pulled, 0.2 * (1 - pulled) + 0.001, 0.26 * (1 - pulled) + 0.001, C.page, (1 - pulled) * fadeIn + ramp(t, L - 0.5, L - 0.1));
      break;
    }
    case "file_open": {
      lower.begin(1);
      const open = ramp(t, 1.15, 1.9) * (1 - ramp(t, L - 0.7, L - 0.1));
      const halfW = 0.18;
      lower.bar(-halfW / 2 - open * 0.25, 0, halfW * (1 - 0.6 * open), 0.3, C.folder, fadeIn, 1.1);
      lower.bar(halfW / 2 + open * 0.25, 0, halfW * (1 - 0.6 * open), 0.3, C.folder, fadeIn, 1.1);
      lines(lower, 7, 0.1, 0.03, 111, C.code, 7 * open, -0.18, 0.3, open);
      break;
    }
    case "computer": {
      lower.begin(0.6);
      upper.begin(0.6);
      for (let i = 0; i < 6; i++) {
        const blink = bump((t + i * 0.37) % 1.1, 0, 0.3);
        lower.bar(-0.5 + i * 0.2, -0.1, 0.12, 0.08, C.window, 0.25 + 0.6 * blink, 0.8);
        upper.bar(-0.5 + i * 0.2, -0.05, 0.12, 0.08, C.window, 0.25 + 0.6 * blink, 0.8);
      }
      break;
    }
    case "web_search": {
      upper.begin(0);
      const query = ramp(t, 0.15, 1.2);
      lower.begin(1);
      lower.bar(-0.25 + 0.3 * query, H - 0.04, 0.6 * query + 0.001, 0.03, C.page, fadeIn, 0.9);
      for (let i = 0; i < 9; i++) {
        const on = bump(t, 1.3 + i * 0.12, L - 0.1, 0.4);
        const u = noise(i * 9.1) * 2 - 1;
        const v = noise(i * 4.7) * 2 - 1;
        upper.bar(u * 0.6, 0.04 + v * 0.13, 0.04 + 0.03 * on, 0.04 + 0.03 * on, C.dot, on, 2.6);
      }
      for (let i = 0; i < 5; i++) {
        const on = ramp(t, 2.0 + i * 0.18, 2.3 + i * 0.18) * (1 - ramp(t, L - 0.2, L));
        lower.bar(-0.2, 0.06 - i * 0.05, 0.7 * on + 0.001, 0.036, C.window, on * 0.9, 1.0);
      }
      break;
    }
    case "web_fetch": {
      const at = { x: 0.25, y: 0.05 };
      const hit = bump(t, 0.7, 1.3, 0.2);
      upper.begin(0);
      upper.bar(at.x, at.y, 0.04 + 0.04 * hit, 0.04 + 0.04 * hit, C.dot, 0.3 + hit, 2.6);
      const grow = ramp(t, 1.1, 1.9) * (1 - ramp(t, L - 0.35, L - 0.05));
      lower.begin(grow);
      lower.bar(at.x * (1 - grow), 0.15 * (1 - grow), 0.05 + 1.35 * grow, 0.05 + 0.34 * grow, C.page, grow, 0.8);
      lines({ ...lower, bar: (x, y, w, h, c, o) => lower.bar(x, y, w, h, c === C.code ? "#3b4a63" : c, o, 0.4) }, 7, 0.12, 0.035, 121, C.code, 7 * grow, -0.55, 0.7, grow);
      break;
    }
    case "codex": {
      lower.begin(1);
      lower.bar(0, H - 0.01, 1.4, 0.025, C.codex, 1, 1.4);
      const off = (t / L) * 0.18;
      for (let i = 0; i < 12; i++) {
        const y = H - 0.06 - i * 0.026 + (off % 0.026);
        if (y < -H) continue;
        const row = i + Math.floor(off / 0.026) + st.cycle * 7;
        const kind = noise(row * 2.3);
        const w = 0.15 + noise(row * 5.9) * 0.6;
        lower.bar(-0.66 + w / 2, y, w, 0.016, kind > 0.8 ? C.green : kind > 0.65 ? C.red : C.codex, 0.95);
      }
      break;
    }
  }
  lower.end();
  upper.end();
}

export const HACKER_KIT: Kit = { kind: "hacker_station", face: 1, moves: HACKER_MOVES, fx: hackerFx };

void pose;
