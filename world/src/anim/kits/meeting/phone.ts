import type { Vec3 } from "../../../character/pose";
import { IN_PLACE } from "../../ekb";
import type { Frame } from "../../frame";
import { smooth } from "../../sequence";
import { hunch } from "../../stance";
import { body, bump, clamp01, mark, ramp } from "../kit";
import type { Ctx, Info, Kit, MoveDef, Phase } from "../types";
import { hash, mixV, origin } from "./common";

export const PHONE = {
  hold: [0.03, 1.3, 0.31] as Vec3,
  pocket: [0.18, 0.93, 0.05] as Vec3,
  tiltHold: -0.85,
  tiltPocket: -1.45,
  arc: 0.08,
  under: 0.032,
  finger: 0.05,
  tap: 0.022,
  span: 0.018,
  hunch: 0.12,
  gaze: 0.6,
  scale: 1.5,
  enter: 0.8,
  exit: 0.8,
  showAt: 0.25,
  balloon: { at: [0.28, 1.56, 0.34] as Vec3, step: 0.108, zig: 0.03, yaw: -0.35, tilt: 0.12, count: 4, first: 0.3, every: 0.42, gone: 3.0, scale: 2.0 },
  clock: { at: [-0.17, 1.47, 0.37] as Vec3, yaw: -0.3, tilt: 0.2, radius: 0.13, ticks: 12, open: [0.15, 0.55] as [number, number], from: 0.75, to: 2.6, span: 0.62, touch: 0.035 },
  silent: { up: 0.6, read: 1.2, pause: 1.75, down: 2.3, low: 0.82 },
  loops: { ask_user: 2.9, stay_silent: 2.5, reach_out: 3.5, reach_out_list: 3.5, proactive_update: 3.8 },
};

type Grip = { raise: number; tap: number; tapAt: number; scroll: number; look: number };

export function screenNormal(tilt: number): Vec3 {
  return [0, Math.cos(tilt), Math.sin(tilt)];
}

export function phoneAt(f: Frame, raise: number): { at: Vec3; tilt: number; local: Vec3 } {
  const k = smooth(clamp01(raise));
  const local = mixV(PHONE.pocket, PHONE.hold, k);
  local[2] += PHONE.arc * Math.sin(Math.PI * k);
  const tilt = PHONE.tiltPocket + (PHONE.tiltHold - PHONE.tiltPocket) * k;
  return { at: body(f, local), tilt, local };
}

function holding(ctx: Ctx, t: number, g: Grip): Frame {
  const f = origin(ctx, t);
  if (g.raise <= 0) return f;
  const p = phoneAt(f, g.raise);
  const n = screenNormal(p.tilt);
  const under: Vec3 = [p.local[0] + 0.01 - n[0] * PHONE.under, p.local[1] - n[1] * PHONE.under, p.local[2] - n[2] * PHONE.under];
  f.hands.L = { p: body(f, under), w: 1, elbow: [1, -1, -0.2], wrist: [0.3, 0, -0.9] };
  const up: Vec3 = [0, -n[2], n[1]];
  const u = (hash(Math.floor(g.tapAt * 9)) - 0.5) * 2 * PHONE.span;
  const v = (hash(Math.floor(g.tapAt * 9) + 3) - 0.5) * 2 * PHONE.span + g.scroll;
  const lift = PHONE.finger + PHONE.tap * (1 - g.tap);
  const tip: Vec3 = [p.local[0] + u + n[0] * lift + up[0] * v, p.local[1] + n[1] * lift + up[1] * v, p.local[2] + n[2] * lift + up[2] * v];
  const reach = smooth(clamp01(g.raise));
  f.hands.R = { p: body(f, tip), w: reach, elbow: [-1, -1, -0.3], wrist: [0.5, 0, 0.3] };
  f.body = hunch(f.body, PHONE.hunch * g.look);
  f.look = { p: p.at, w: PHONE.gaze * g.look };
  f.held = [{ kind: "phone_case", hand: null, at: p.at, rot: [p.tilt, 0, 0], scale: PHONE.scale, opacity: smooth(clamp01(g.raise / PHONE.showAt)) }];
  return f;
}

function typing(t: number, from: number, to: number, rate = 7): { tap: number; tapAt: number } {
  if (t < from || t > to) return { tap: 0, tapAt: 0 };
  const k = (t - from) * rate;
  return { tap: Math.max(0, Math.sin((k % 1) * Math.PI)) * bump(t, from, to, (to - from) * 0.7), tapAt: Math.floor(k) / 9 };
}

function phoneMove(id: keyof typeof PHONE.loops, loop: (ctx: Ctx, t: number, info: Info) => Frame): MoveDef {
  return {
    id,
    group: "tool",
    item: IN_PLACE,
    held: "phone",
    enter: PHONE.enter,
    loop: PHONE.loops[id],
    exit: PHONE.exit,
    placed: "origin",
    facing: "free",
    frame(ctx: Ctx, phase: Phase, t: number, info: Info) {
      if (phase === "loop") return loop(ctx, t, info);
      const start = loop(ctx, 0, { ...info, cycle: 0 });
      const k = phase === "enter" ? t / PHONE.enter : 1 - t / PHONE.exit;
      const raised = start.held.length > 0;
      if (!raised) return origin(ctx, t);
      const f = holding(ctx, t, { raise: k, tap: 0, tapAt: 0, scroll: 0, look: smooth(k) });
      f.marks = start.marks.map((m) => ({ ...m, k: m.k * smooth(k) }));
      return f;
    },
  };
}

const askUser = phoneMove("ask_user", (ctx, t, info) => {
  const L = PHONE.loops.ask_user;
  const first = info.cycle === 0;
  const ty = first ? typing(t, 0.1, 1.3) : { tap: 0, tapAt: 0 };
  const send = first ? bump(t, 1.3, 1.75) : 0;
  const f = holding(ctx, t, { raise: 1, tap: ty.tap, tapAt: ty.tapAt, scroll: 0.03 * send, look: 1 });
  const q = first ? ramp(t, 1.45, 1.85) : 1;
  f.marks = [mark("question", q)];
  if (!first) f.body = hunch(f.body, -0.05 * Math.sin((t / L) * Math.PI * 2));
  return f;
});

const staySilent = phoneMove("stay_silent", (ctx, t) => {
  const S = PHONE.silent;
  const raise = t < S.up ? ramp(t, 0, S.up) : t < S.pause ? 1 - (1 - S.low) * ramp(t, S.read, S.read + 0.3) : S.low * (1 - ramp(t, S.pause, S.down));
  const look = t < S.read ? smooth(raise) : t < S.pause ? 1 - 0.75 * ramp(t, S.read, S.read + 0.35) : 0.25 * (1 - ramp(t, S.pause, S.down));
  const f = holding(ctx, t, { raise: Math.max(raise, 0.0001), tap: 0, tapAt: 0, scroll: 0.02 * ramp(t, 0.7, 1.1), look });
  if (raise <= 0.0001) f.held = [];
  f.body = hunch(f.body, -0.06 * bump(t, S.read + 0.1, S.pause + 0.1));
  return f;
});

const reachOut = phoneMove("reach_out", (ctx, t) => {
  const L = PHONE.loops.reach_out;
  const raise = t < 0.55 ? 0 : t < 1.05 ? ramp(t, 0.55, 1.05) : t < L - 0.55 ? 1 : 1 - ramp(t, L - 0.55, L - 0.05);
  const ty = typing(t, 1.1, L - 0.6, 11);
  const f = raise > 0 ? holding(ctx, t, { raise, tap: ty.tap, tapAt: ty.tapAt, scroll: 0, look: smooth(raise) }) : origin(ctx, t);
  const jolt = bump(t, 0, 0.5, 0.1);
  f.body = hunch(f.body, -0.12 * jolt);
  f.marks = [mark("idea", bump(t, 0.05, L - 0.2, L - 0.9))];
  return f;
});

function sheet(at: Vec3, yaw: number, tilt: number): (u: number, v: number, d?: number) => Vec3 {
  const sy = Math.sin(yaw);
  const cy = Math.cos(yaw);
  const sx = Math.sin(tilt);
  const cx = Math.cos(tilt);
  const u: Vec3 = [cy, 0, -sy];
  const v: Vec3 = [sy * sx, cx, cy * sx];
  const n: Vec3 = [sy * cx, -sx, cy * cx];
  return (a, b, d = 0) => [0, 1, 2].map((i) => at[i] + u[i] * a + v[i] * b + n[i] * d) as Vec3;
}

const reachOutList = phoneMove("reach_out_list", (ctx, t) => {
  const B = PHONE.balloon;
  const swipe = (t % 0.9) / 0.9;
  const scroll = t > 0.4 && t < 2.9 ? 0.03 * Math.sin(swipe * Math.PI * 2) : 0;
  const f = holding(ctx, t, { raise: 1, tap: bump(swipe, 0.2, 0.6), tapAt: 0, scroll, look: 1 });
  const on = sheet(B.at, B.yaw, B.tilt);
  for (let i = 0; i < B.count; i++) {
    const show = ramp(t, B.first + i * B.every, B.first + i * B.every + 0.25) * (1 - ramp(t, B.gone + i * 0.05, B.gone + 0.3 + i * 0.05));
    if (show <= 0.001) continue;
    const local = on((i % 2 ? -1 : 1) * B.zig, -i * B.step + 0.03 * (1 - show));
    f.held.push({ kind: i % 2 ? "msg_balloon_mine" : "msg_balloon", hand: null, at: body(f, local), rot: [B.tilt, B.yaw, 0], scale: B.scale * (0.7 + 0.3 * show), opacity: show });
  }
  const p = phoneAt(f, 1);
  const top = on(0, 0);
  const k = ramp(t, 0.3, 1.6);
  f.look = { p: body(f, mixV(p.local, [top[0], top[1] - 0.12, top[2]], 0.6 * k * (1 - ramp(t, B.gone, B.gone + 0.4)))), w: PHONE.gaze };
  return f;
});

const proactiveUpdate = phoneMove("proactive_update", (ctx, t) => {
  const C = PHONE.clock;
  const L = PHONE.loops.proactive_update;
  const open = ramp(t, C.open[0], C.open[1]) * (1 - ramp(t, L - 0.4, L - 0.05));
  const sweep = ramp(t, C.from, C.to);
  const a = sweep * C.span * Math.PI * 2;
  const f = holding(ctx, t, { raise: 1, tap: 0, tapAt: 0, scroll: 0, look: 1 });
  const p = phoneAt(f, 1);
  const grow = 0.35 + 0.65 * open;
  const center = mixV([p.local[0], p.local[1] + 0.05, p.local[2]], C.at, open);
  const on = sheet(center, C.yaw, C.tilt);
  const rot: Vec3 = [C.tilt, C.yaw, 0];
  if (open > 0.001) {
    f.held.push({ kind: "phone_clock", hand: null, at: body(f, center), rot, opacity: open, scale: grow });
    f.held.push({ kind: "clock_hand", hand: null, at: body(f, on(0, 0, 0.006)), rot: [C.tilt, C.yaw, -a], opacity: open, scale: grow });
    const lit = Math.floor((a / (Math.PI * 2)) * C.ticks + 0.001);
    for (let i = 0; i <= lit; i++) {
      const b = (i / C.ticks) * Math.PI * 2;
      const r = C.radius * 0.7 * grow;
      f.held.push({ kind: "clock_tick", hand: null, at: body(f, on(Math.sin(b) * r, Math.cos(b) * r, 0.006)), rot, opacity: open });
    }
  }
  const drag = ramp(t, C.from - 0.35, C.from) * (1 - ramp(t, L - 0.75, L - 0.4));
  if (drag > 0.001) {
    const r = C.radius * 0.62;
    const tip = on(Math.sin(a) * r, Math.cos(a) * r, -C.touch);
    const cur = f.hands.R!;
    cur.p = mixV(cur.p, body(f, tip), drag);
    cur.wrist = [0.2, 0, 0.2];
  }
  f.look = { p: body(f, mixV(p.local, center, open)), w: PHONE.gaze };
  return f;
});

export const KITS: Kit[] = [{ kind: "phone", moves: [askUser, staySilent, reachOut, reachOutList, proactiveUpdate] }];
