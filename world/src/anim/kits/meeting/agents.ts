import type { Vec3 } from "../../../character/pose";
import { IN_PLACE } from "../../ekb";
import type { Frame, Held } from "../../frame";
import { smooth } from "../../sequence";
import { body, bump, clamp01, mark, num, ramp, vec } from "../kit";
import type { Ctx, Info, Kit, MoveDef, Phase } from "../types";
import { eased, mixV, origin, swing } from "./common";

export const AGENT = {
  enter: 0.7,
  exit: 0.7,
  loops: { agent_wait: 3.6, agent_stop: 2.8, parent_message: 2.7, agent_message: 2.6, agent_list: 2.6, agent_status: 2.4 },
  wait: { scale: 2.0, from: [-1.5, 2.55, 1.7] as Vec3, over: [0, 2.15, 0.1] as Vec3, palm: [-0.08, 1.2, 0.32] as Vec3, fly: 1.3, open: 2.0, part: 0.09, turns: 1, settle: 0.6, swap: 0.16, end: 0.035 },
  stop: { palm: [-0.16, 1.5, 0.42] as Vec3 },
  send: { scale: 1.5, palm: [-0.1, 1.2, 0.32] as Vec3, flick: [-0.1, 1.42, 0.42] as Vec3, away: [-0.4, 2.4, 2.4] as Vec3, wave: [0.3, 1.66, 0.14] as Vec3, rise: 0.055 },
  cup: { scale: 1.5, palms: [0, 1.22, 0.3] as Vec3, toss: [0, 1.42, 0.42] as Vec3, away: [0.5, 2.3, 2.5] as Vec3, gap: 0.05 },
  panel: { at: [-0.23, 1.44, 0.4] as Vec3, yaw: -0.5, tilt: 0.12, rows: 4, row: 0.066, top: 0.1, lift: 0.012, tileW: 0.158, tileH: 0.142, cols: 3, split: [0.15, 0.75] as [number, number], merge: 0.5 },
};

function lerp(a: Vec3, b: Vec3, k: number): Vec3 {
  return mixV(a, b, clamp01(k));
}

function arc(a: Vec3, b: Vec3, k: number, h: number): Vec3 {
  const p = lerp(a, b, k);
  p[1] += Math.sin(Math.PI * clamp01(k)) * h;
  return p;
}

function prop(f: Frame, kind: string, local: Vec3, opacity: number, rot: Vec3 = [0, 0, 0], scale = 1): Held {
  return { kind, hand: null, at: body(f, local), rot, opacity: clamp01(opacity), scale };
}

function agentMove(id: keyof typeof AGENT.loops, held: string | null, loop: (ctx: Ctx, t: number, info: Info) => Frame): MoveDef {
  return {
    id,
    group: "tool",
    item: IN_PLACE,
    held,
    enter: AGENT.enter,
    loop: AGENT.loops[id],
    exit: AGENT.exit,
    placed: "origin",
    facing: "free",
    frame(ctx: Ctx, phase: Phase, t: number, info: Info) {
      return eased(ctx, phase, t, AGENT.enter, AGENT.exit, (lt) => loop(ctx, lt, info), info.stopped);
    },
  };
}

const agentWait = agentMove("agent_wait", null, (ctx, t) => {
  const W = AGENT.wait;
  const L = AGENT.loops.agent_wait;
  const f = origin(ctx, t);
  const fly = smooth(clamp01(t / W.fly));
  const pod = arc(W.from, W.over, fly, 0.35);
  const u = clamp01(t / W.open);
  const spin = Math.PI * 2 * W.turns * (1 - (1 - u) * (1 - u));
  const tilt = 0.25 * (1 - ramp(t, W.open - W.settle, W.open - W.swap));
  const open = ramp(t, W.open, W.open + 0.45);
  const swap = ramp(t, W.open - W.swap, W.open);
  const shell = ramp(t, 0, 0.2) * (1 - ramp(t, W.open + 0.35, W.open + 0.7));
  if (swap < 0.999) f.held.push(prop(f, "capsule_green", pod, shell * (1 - swap), [0, spin, tilt], W.scale));
  if (swap > 0.001) {
    const gap = W.end * W.scale + W.part * open;
    f.held.push(prop(f, "capsule_cap_green", [pod[0] + gap, pod[1], pod[2]], shell * swap, [0, 0, -0.6 * open], W.scale));
    f.held.push(prop(f, "capsule_cap_green", [pod[0] - gap, pod[1], pod[2]], shell * swap, [0, Math.PI, -0.6 * open], W.scale));
  }
  if (open > 0.001) f.held.push(prop(f, "flash_green", pod, Math.sin(Math.PI * open) * 0.8, [0, 0, 0], 0.4 + open));
  const fall = ramp(t, W.open + 0.25, W.open + 0.95);
  const card = ramp(t, W.open + 0.2, W.open + 0.4) * (1 - ramp(t, L - 0.45, L - 0.05));
  if (card > 0.001) f.held.push(prop(f, "report_card", arc(W.over, [W.palm[0], W.palm[1] + 0.05, W.palm[2]], fall, 0.05), card, [0.5, 0, 0]));
  const catchHand = bump(t, W.open - 0.1, L - 0.05, 1.0);
  f.hands.R = { p: body(f, W.palm), w: catchHand, elbow: [-1, -1, -0.3], wrist: [-0.9, 0, 0.5] };
  const a = body(f, pod);
  const b = body(f, W.palm);
  const q = smooth(fall);
  f.look = { p: [a[0] + (b[0] - a[0]) * q, a[1] + (b[1] - a[1]) * q, a[2] + (b[2] - a[2]) * q], w: 0.85 * ramp(t, 0, 0.35) * (1 - ramp(t, L - 0.5, L - 0.05)) };
  return f;
});

const agentStop = agentMove("agent_stop", null, (ctx, t) => {
  const f = origin(ctx, t);
  const glow = ramp(t, 0.1, 0.5) * (1 - ramp(t, 1.7, 2.4));
  f.marks = [mark("orb_red", glow)];
  const raise = bump(t, 0.15, 1.9, 0.9);
  f.hands.R = { p: body(f, AGENT.stop.palm), w: raise, elbow: [-1, -0.8, -0.2], wrist: [-1.1, 0, 0.4] };
  f.look = { p: body(f, [0, 1.9, 1.0]), w: 0.5 * glow };
  return f;
});

const parentMessage = agentMove("parent_message", "capsule_green", (ctx, t) => {
  const S = AGENT.send;
  const L = AGENT.loops.parent_message;
  const f = origin(ctx, t);
  f.eyes = 1;
  const hand = vec(t, [
    [0, S.palm],
    [0.9, S.palm],
    [1.2, S.flick],
    [1.6, S.palm],
    [L, S.palm],
  ]);
  const up = 1 - bump(t, 1.4, L, 0.8) * 0.9;
  f.hands.R = { p: body(f, hand), w: up, elbow: [-1, -1, -0.3], wrist: [-0.9, 0, 0.5] };
  const form = ramp(t, 0.15, 0.85);
  const go = ramp(t, 1.05, 1.9);
  const pod: Vec3 = go > 0 ? arc([hand[0], hand[1] + S.rise, hand[2]], S.away, go, 0.25) : [hand[0], hand[1] + S.rise, hand[2]];
  const show = form * (1 - ramp(t, 1.55, 1.9));
  if (show > 0.001) f.held.push(prop(f, "capsule_green", pod, show, [0, t * 4, 0], S.scale * (0.3 + 0.7 * form)));
  const waving = bump(t, 1.05, L - 0.05, 0.7);
  const sway = Math.sin(((t - 1.25) / 0.36) * Math.PI * 2) * 0.06 * bump(t, 1.3, 2.3, 0.6);
  f.hands.L = { p: body(f, swing("L", [S.wave[0] + sway, S.wave[1], S.wave[2]], waving)), w: 1, elbow: [1, -0.5, -0.1], wrist: [0, 0, -0.25 * sway * 10] };
  f.look = { p: body(f, go > 0 && go < 1 ? pod : hand), w: 0.7 };
  return f;
});

const agentMessage = agentMove("agent_message", "capsule_blue", (ctx, t) => {
  const C = AGENT.cup;
  const L = AGENT.loops.agent_message;
  const f = origin(ctx, t);
  const mid = vec(t, [
    [0, C.palms],
    [0.9, C.palms],
    [1.2, C.toss],
    [1.7, C.palms],
    [L, C.palms],
  ]);
  const w = 1 - bump(t, 1.6, L, 0.6) * 0.85;
  f.hands.L = { p: body(f, [mid[0] + C.gap, mid[1], mid[2]]), w, elbow: [1, -1, -0.3], wrist: [-0.8, 0, -0.6] };
  f.hands.R = { p: body(f, [mid[0] - C.gap, mid[1], mid[2]]), w, elbow: [-1, -1, -0.3], wrist: [-0.8, 0, 0.6] };
  const form = ramp(t, 0.15, 0.8);
  const go = ramp(t, 1.0, 1.85);
  const pod: Vec3 = go > 0 ? arc([mid[0], mid[1] + 0.06, mid[2]], C.away, go, 0.3) : [mid[0], mid[1] + 0.06, mid[2]];
  const show = form * (1 - ramp(t, 1.5, 1.85));
  if (show > 0.001) f.held.push(prop(f, "capsule_blue", pod, show, [0, t * 4, 0], C.scale * (0.3 + 0.7 * form)));
  f.look = { p: body(f, go > 0 && go < 1 ? pod : mid), w: 0.75 };
  return f;
});

type Axes = { u: Vec3; v: Vec3; n: Vec3 };

function axes(): Axes {
  const P = AGENT.panel;
  const sy = Math.sin(P.yaw);
  const cy = Math.cos(P.yaw);
  const sx = Math.sin(P.tilt);
  const cx = Math.cos(P.tilt);
  return { u: [cy, 0, -sy], v: [sy * sx, cx, cy * sx], n: [sy * cx, -sx, cy * cx] };
}

function onPanel(u: number, v: number, d = 0): Vec3 {
  const P = AGENT.panel;
  const A = axes();
  return [0, 1, 2].map((i) => P.at[i] + A.u[i] * u + A.v[i] * v + A.n[i] * d) as Vec3;
}

function screen(f: Frame, kind: string, u: number, v: number, d: number, opacity: number, scale = 1): void {
  const P = AGENT.panel;
  f.held.push(prop(f, kind, onPanel(u, v, d), opacity, [P.tilt, P.yaw, 0], scale));
}

function panel(f: Frame, opacity: number): void {
  screen(f, "holo_panel", 0, 0, 0, opacity);
  f.look = { p: body(f, onPanel(0, 0.02)), w: 0.75 };
}

const agentList = agentMove("agent_list", null, (ctx, t) => {
  const P = AGENT.panel;
  const L = AGENT.loops.agent_list;
  const f = origin(ctx, t);
  panel(f, 1);
  const out = 1 - ramp(t, L - 0.4, L - 0.08);
  for (let i = 0; i < P.rows; i++) {
    const show = ramp(t, 0.15 + i * 0.22, 0.4 + i * 0.22) * out;
    if (show > 0.001) screen(f, "holo_row", 0.012 + 0.02 * (1 - show), P.top - i * P.row, -P.lift, show);
  }
  const row = num(t, [
    [0.35, 0],
    [0.75, 0],
    [1.05, 1],
    [1.35, 2],
    [1.65, 3],
  ]);
  const finger = onPanel(-0.2, P.top - row * P.row, -0.05);
  const point = bump(t, 0.1, L - 0.05, L - 1.0);
  f.hands.R = { p: body(f, swing("R", finger, point)), w: 1, elbow: [-1, -0.9, -0.2], wrist: [0.1, 0, 0.35] };
  f.look = { p: body(f, onPanel(-0.04, P.top - row * P.row * point)), w: 0.75 };
  return f;
});

const agentStatus = agentMove("agent_status", null, (ctx, t) => {
  const P = AGENT.panel;
  const L = AGENT.loops.agent_status;
  const f = origin(ctx, t);
  const split = ramp(t, P.split[0], P.split[1]) * (1 - ramp(t, L - P.merge, L - 0.05));
  panel(f, 1 - 0.8 * split);
  const gapU = P.tileW + 0.008;
  const gapV = P.tileH + 0.008;
  for (let r = 0; r < 2; r++)
    for (let c = 0; c < P.cols; c++) {
      const i = r * P.cols + c;
      const tu = (c - 1) * gapU * split;
      const tv = (0.5 - r) * gapV * split;
      const s = 0.45 + 0.55 * split;
      screen(f, "holo_view", tu, tv, -0.004, split, s);
      const pan = Math.sin(t * (1.3 + 0.3 * i) + i * 1.9);
      const bob = Math.sin(t * (2.1 + 0.2 * i) + i * 0.7);
      screen(f, "holo_dot", tu + pan * P.tileW * 0.28 * s, tv + (0.004 + bob * 0.012) * s, -0.008, split * (0.55 + 0.45 * (1 - Math.abs(pan))), s);
    }
  const spread = 0.2 * split;
  const hold = bump(t, 0.05, L - 0.02, L - 0.9);
  f.hands.L = { p: body(f, swing("L", onPanel(0.05 + spread, -0.1, -0.06), hold)), w: 1, elbow: [1, -1, -0.3], wrist: [0, 0, -0.4] };
  f.hands.R = { p: body(f, swing("R", onPanel(-0.05 - spread, -0.1, -0.06), hold)), w: 1, elbow: [-1, -1, -0.3], wrist: [0, 0, 0.4] };
  return f;
});

export const KITS: Kit[] = [{ kind: "agents", moves: [agentWait, agentStop, parentMessage, agentMessage, agentList, agentStatus] }];
