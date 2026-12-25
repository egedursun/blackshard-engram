import * as THREE from "three";
import type { Vec3 } from "../../../character/pose";
import { GAME_PAD, GAMEROOM_GEAR } from "../../../items/gameroom-gear";
import { forwardOf, rightOf } from "../../../layout";
import { blend, dirToWorld, type Frame, type Held } from "../../frame";
import { smooth } from "../../sequence";
import { nudge } from "../../stance";
import { body, bump, clamp01, spotOf, type Seat } from "../kit";
import type { Ctx, FxState, Info, Kit, Live, Phase, Spot } from "../types";
import { fadeHeld, lookTo, reachTo } from "../private/util";
import { sitDown, seatedOn, show, standAt, standUp } from "../salon/common";
import { orient, type Aim } from "./orient";

const M = GAMEROOM_GEAR.media;
const D = GAME_PAD;

export const CONSOLE = {
  enter: 4.2,
  loop: 10,
  exit: 3.6,
  front: 0.42,
  feet: 0.5,
  sit: [0, 2.0] as [number, number],
  reach: [2.0, 2.6] as [number, number],
  lift: [2.6, 3.2] as [number, number],
  join: [3.0, 3.5] as [number, number],
  settle: [3.4, 4.2] as [number, number],
  put: { free: [0, 0.45] as [number, number], down: [0.45, 1.05] as [number, number], release: 1.05, back: [1.05, 1.45] as [number, number], rise: [1.45, 3.0] as [number, number], step: [3.0, 3.6] as [number, number] },
  cut: { drop: [0, 0.3] as [number, number], rise: [0.15, 1.0] as [number, number], hand: 0.35 },
  fade: 0.12,
  hold: { up: 0.3, ahead: 0.3, pitch: -0.5 },
  carry: { side: -0.1, up: 0.34, ahead: 0.26, pitch: -0.2, yaw: 0.2 },
  grip: { out: 0.012, down: -0.004, back: 0.01 },
  aim: { inward: 0.45, down: 0.1, palmUp: -0.3 },
  reachLean: 0.28,
  unlean: 0.25,
  lean: { base: 0.12, intense: 0.16, roll: 0.07, padRoll: 1.6 },
  thumbs: { roll: 0.09, rate: 5.5 },
  beats: [
    [0, 0, 0],
    [1.2, -1, 0.2],
    [2.0, 0.4, 0.5],
    [2.9, 1, 0.3],
    [3.8, 0, 1],
    [4.6, -0.6, 0.8],
    [5.6, 0.2, 0.2],
    [6.4, 1, 0.6],
    [7.3, -0.4, 1],
    [8.4, 0.3, 0.3],
    [9.3, 0, 0],
    [10, 0, 0],
  ] as [number, number, number][],
  taps: { L: [[0.6, 2.4], [3.6, 5.2], [6.2, 8.8]] as [number, number][], R: [[1.4, 2.0], [2.8, 4.6], [5.8, 6.6], [7.2, 9.0]] as [number, number][] },
};

const C = CONSOLE;

export type PadPose = { at: Vec3; quat: THREE.Quaternion };

function seatOf(s: Spot): Seat {
  return { x: s.pose.x, y: s.pose.y, heading: s.poseLook, height: GAMEROOM_GEAR.sofa.seat, feet: C.feet };
}

export function padRestPose(s: Spot): PadPose {
  const S = D.seat;
  const r = rightOf(s.poseLook);
  const f = forwardOf(s.poseLook);
  const x = s.pose.x + r.x * S.right + f.x * S.ahead;
  const z = s.pose.y + r.y * S.right + f.y * S.ahead;
  return { at: [x, GAMEROOM_GEAR.sofa.seat + S.lift * D.scale, z], quat: new THREE.Quaternion().setFromEuler(new THREE.Euler(S.tilt, s.poseLook + S.turn, 0, "YXZ")) };
}

function padAt(f: Frame, local: Vec3, pitch: number, yaw = 0, roll = 0): PadPose {
  return { at: body(f, local), quat: new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch, f.heading + yaw, roll, "YXZ")) };
}

function mixPad(a: PadPose, b: PadPose, k: number): PadPose {
  const q = smooth(clamp01(k));
  return { at: [a.at[0] + (b.at[0] - a.at[0]) * q, a.at[1] + (b.at[1] - a.at[1]) * q + Math.sin(Math.PI * q) * 0.04, a.at[2] + (b.at[2] - a.at[2]) * q], quat: a.quat.clone().slerp(b.quat, q) };
}

function gripOf(p: PadPose, side: "L" | "R"): Vec3 {
  const sx = side === "L" ? 1 : -1;
  const G = D.grip;
  const o = new THREE.Vector3(sx * (G.x * D.scale + C.grip.out), G.y * D.scale - C.grip.down, G.z * D.scale - C.grip.back).applyQuaternion(p.quat);
  return [p.at[0] + o.x, p.at[1] + o.y, p.at[2] + o.z];
}

function padHeld(f: Frame, p: PadPose, opacity = 1): Held {
  const e = new THREE.Euler().setFromQuaternion(p.quat, "YXZ");
  const yaw = Math.atan2(Math.sin(e.y - f.heading), Math.cos(e.y - f.heading));
  return { kind: "game_pad", hand: null, opacity, at: p.at, rot: [e.x, yaw, e.z] };
}

function padDir(p: PadPose, v: Vec3): Vec3 {
  const o = new THREE.Vector3(...v).applyQuaternion(p.quat);
  return [o.x, o.y, o.z];
}

function gripAim(p: PadPose, side: "L" | "R"): Aim {
  const sx = side === "L" ? 1 : -1;
  const A = C.aim;
  return { fingers: padDir(p, [-sx * A.inward, -A.down, 1]), palm: padDir(p, [-sx, A.palmUp, 0]) };
}

function holdPad(f: Frame, p: PadPose, sides: ("L" | "R")[], rolls: Partial<Record<"L" | "R", number>> = {}): Frame {
  const aims: Partial<Record<"L" | "R", Aim>> = {};
  for (const side of sides) {
    reachTo(f, side, gripOf(p, side), 1, { elbow: side === "L" ? [0.7, -1, -0.2] : [-0.7, -1, -0.2] });
    const a = gripAim(p, side);
    const r = rolls[side] ?? 0;
    if (r) {
      const sx = side === "L" ? 1 : -1;
      const axis = new THREE.Vector3(...a.fingers).normalize();
      const palm = new THREE.Vector3(...a.palm).applyAxisAngle(axis, sx * r);
      a.palm = [palm.x, palm.y, palm.z];
    }
    aims[side] = a;
  }
  orient(f, aims);
  f.held = [...f.held.filter((h) => h.kind !== "game_pad"), padHeld(f, p)];
  return f;
}

function screenAt(s: Spot): Vec3 {
  const [, th] = M.tv;
  return s.model(0, M.height + M.stand + th / 2, -0.098);
}

function beatAt(t: number): { roll: number; intense: number } {
  const B = C.beats;
  const u = ((t % C.loop) + C.loop) % C.loop;
  for (let i = 1; i < B.length; i++) {
    if (u <= B[i][0]) {
      const k = smooth((u - B[i - 1][0]) / (B[i][0] - B[i - 1][0]));
      return { roll: B[i - 1][1] + (B[i][1] - B[i - 1][1]) * k, intense: B[i - 1][2] + (B[i][2] - B[i - 1][2]) * k };
    }
  }
  return { roll: 0, intense: 0 };
}

function tapping(t: number, spans: [number, number][], phase: number): number {
  let k = 0;
  for (const [a, b] of spans) k = Math.max(k, bump(t, a, b, (b - a) * 0.6));
  return k * Math.sin((t * C.thumbs.rate + phase) * Math.PI * 2) * C.thumbs.roll;
}

function sitting(s: Spot, t: number): Frame {
  return seatedOn(seatOf(s), t);
}

function playPad(f: Frame, t: number): PadPose {
  const b = beatAt(t);
  const H = C.hold;
  const y = f.body.hips[1] + 0.95 + H.up - 0.03 * b.intense;
  return padAt(f, [0, y, H.ahead + 0.03 * b.intense], H.pitch + 0.1 * b.intense, 0, -b.roll * C.lean.roll * C.lean.padRoll);
}

function playing(s: Spot, t: number): Frame {
  const f = sitting(s, t);
  const b = beatAt(t);
  const L = C.lean;
  const forward = L.base + L.intense * b.intense;
  nudge(f.body, "spine", forward * 0.6, 0, b.roll * L.roll * 0.5);
  nudge(f.body, "chest", forward * 0.4, 0, b.roll * L.roll * 0.5);
  nudge(f.body, "head", -forward * 0.6, 0, -b.roll * L.roll * 0.4);
  const p = playPad(f, t);
  holdPad(f, p, ["L", "R"], { L: tapping(t, C.taps.L, 0), R: tapping(t, C.taps.R, 0.3) });
  lookTo(f, screenAt(s), 0.95);
  return f;
}

function carryPad(f: Frame): PadPose {
  const K = C.carry;
  return padAt(f, [K.side, f.body.hips[1] + 0.95 + K.up, K.ahead], K.pitch, K.yaw, 0);
}

function sm(t: number, span: [number, number]): number {
  return smooth(clamp01((t - span[0]) / (span[1] - span[0])));
}

function leanRight(f: Frame, k: number): Frame {
  nudge(f.body, "spine", C.reachLean * 0.5 * k, 0, C.reachLean * k);
  nudge(f.body, "chest", C.reachLean * 0.3 * k, 0, C.reachLean * 0.5 * k);
  return f;
}

function restHand(f: Frame, side: "L" | "R"): Vec3 {
  const h = f.hands[side];
  return h ? [h.p[0], h.p[1], h.p[2]] : body(f, [side === "L" ? 0.12 : -0.12, 0.6, 0.24]);
}

function lerp3(a: Vec3, b: Vec3, k: number, lift = 0): Vec3 {
  const q = smooth(clamp01(k));
  return [a[0] + (b[0] - a[0]) * q, a[1] + (b[1] - a[1]) * q + lift * Math.sin(Math.PI * clamp01(k)), a[2] + (b[2] - a[2]) * q];
}

function reachRest(s: Spot, f: Frame, k: number, look: number): Frame {
  const rest = padRestPose(s);
  const lap = restHand(f, "R");
  const grip = gripOf(rest, "R");
  reachTo(f, "R", lerp3(lap, grip, k, 0.05), 1, { elbow: [-0.6, -1, -0.1] });
  orient(f, { R: { fingers: lerp3([0, -1, 0], gripAim(rest, "R").fingers, k), palm: lerp3(dirToWorld(f.heading, [1, 0, 0]), gripAim(rest, "R").palm, k) } });
  lookTo(f, rest.at, look);
  return f;
}

function enterFrame(s: Spot, t: number): Frame {
  const stand = standAt(s.stand, s.look, t);
  const seat = seatOf(s);
  if (t < C.sit[1]) return sitDown(stand, seat, (t - C.sit[0]) / (C.sit[1] - C.sit[0]), t, C.front);
  const rest = padRestPose(s);
  if (t < C.reach[1]) {
    const f = sitting(s, t);
    const k = sm(t, C.reach);
    leanRight(f, k);
    reachRest(s, f, k, 0.8 * k);
    return f;
  }
  if (t < C.settle[0]) {
    const f = sitting(s, t);
    leanRight(f, 1 - sm(t, [C.lift[0] + C.unlean, C.lift[1]]));
    const p = mixPad(rest, carryPad(f), sm(t, C.lift));
    const join = sm(t, C.join);
    holdPad(f, p, join > 0 ? ["L", "R"] : ["R"]);
    if (join > 0 && join < 1 && f.hands.L) {
      const lap = body(f, [0.12, f.body.hips[1] + 1.05, 0.24]);
      f.hands.L = { ...f.hands.L, p: lerp3(lap, f.hands.L.p, join, 0.03) };
    }
    lookTo(f, lerp3(rest.at, p.at, sm(t, C.lift)), 0.8);
    return f;
  }
  const a = sitting(s, t);
  holdPad(a, carryPad(a), ["L", "R"]);
  lookTo(a, carryPad(a).at, 0.8);
  const b = playing(s, 0);
  const f = blend(a, b, sm(t, C.settle));
  f.held = [padHeld(f, mixPad(carryPad(a), playPad(b, 0), sm(t, C.settle)))];
  return f;
}

function putDown(s: Spot, t: number, from: Frame): Frame {
  const P = C.put;
  const rest = padRestPose(s);
  if (t < P.down[0]) {
    const a = playing(s, 0);
    const b = sitting(s, t);
    holdPad(b, carryPad(b), ["R"]);
    const f = blend(a, b, sm(t, P.free));
    f.held = [padHeld(f, mixPad(playPad(a, 0), carryPad(b), sm(t, P.free)))];
    void from;
    return f;
  }
  const f = sitting(s, t);
  if (t < P.release) {
    const k = sm(t, P.down);
    leanRight(f, k);
    holdPad(f, mixPad(carryPad(f), rest, k), ["R"]);
    lookTo(f, rest.at, 0.8 * k);
    return f;
  }
  const k = sm(t, P.back);
  leanRight(f, 1 - k);
  reachRest(s, f, 1 - k, 0.8 * (1 - k));
  return f;
}

function cutFrame(s: Spot, t: number, info: Info): Frame {
  const k = t / C.exit;
  const stand = standAt(s.stand, s.look, t);
  const seat = seatOf(s);
  const st = info.stopped;
  if (st?.phase === "enter" && st.t < C.sit[1]) {
    const from = (st.t - C.sit[0]) / (C.sit[1] - C.sit[0]);
    return standUp(stand, seat, 1 - from * (1 - k), t, C.front);
  }
  const holding = !(st?.phase === "enter" && st.t < C.reach[1]);
  const rise = sm(k, C.cut.rise);
  const up = standUp(stand, seat, rise, t, C.front);
  if (!holding) return rise > 0 ? up : sitting(s, t);
  const rest = padRestPose(s);
  const drop = sm(k, C.cut.drop);
  const start = info.from?.held.find((h) => h.kind === "game_pad");
  const from: PadPose = start?.at && start.rot ? { at: start.at, quat: new THREE.Quaternion().setFromEuler(new THREE.Euler(start.rot[0], (info.from?.heading ?? seat.heading) + start.rot[1], start.rot[2], "YXZ")) } : rest;
  const p = mixPad(from, rest, drop);
  const grip = gripOf(p, "R");
  if (rise <= 0) {
    const f = sitting(s, t);
    leanRight(f, drop);
    reachTo(f, "R", grip, 1, { elbow: [-0.6, -1, -0.1] });
    orient(f, { R: gripAim(p, "R") });
    f.held = [padHeld(f, p)];
    return f;
  }
  const w = clamp01(rise / C.cut.hand);
  leanRight(up, drop * (1 - smooth(w)));
  const own = up.hands.R;
  if (own) reachTo(up, "R", lerp3(grip, [own.p[0], own.p[1], own.p[2]], w), 1, { elbow: own.elbow ?? [-0.6, -1, -0.1] });
  else reachTo(up, "R", grip, 1 - smooth(w), { elbow: [-0.6, -1, -0.1] });
  const aimed = up.hands.R!.p;
  orient(up, { R: gripAim(p, "R") });
  const q = smooth(w);
  const h = { ...up.hands.R!, p: q > 0 ? aimed : up.hands.R!.p };
  const keep = own?.wrist ?? [0, 0, 0];
  up.hands.R = { ...h, twist: (h.twist ?? 0) * (1 - q) + (own?.twist ?? 0) * q, wrist: lerp3(h.wrist ?? [0, 0, 0], keep, q) };
  up.held = [padHeld(up, p)];
  return up;
}

function exitFrame(s: Spot, t: number, info: Info): Frame {
  if (info.cut) return cutFrame(s, t, info);
  const P = C.put;
  const stand = standAt(s.stand, s.look, t);
  if (t < P.rise[0]) return putDown(s, t, info.from ?? playing(s, 0));
  return standUp(stand, seatOf(s), sm(t, [P.rise[0], P.step[1]]), t, C.front);
}

function consoleFrame(ctx: Ctx, phase: Phase, t: number, info: Info): Frame {
  const s = spotOf(ctx);
  if (phase === "enter") return enterFrame(s, t);
  if (phase === "loop") return playing(s, t);
  return exitFrame(s, t, info);
}

export function padShown(st: FxState): number {
  const fade = (t: number, at: number) => clamp01((t - at) / C.fade);
  if (st.move !== "video_game" || st.phase === "idle") return 1;
  if (st.phase === "enter") return 1 - fade(st.t, C.reach[1]);
  if (st.phase === "loop") return 0;
  if (st.cut) {
    if (st.stopped?.phase === "enter" && st.stopped.t < C.reach[1]) return 1;
    return smooth(clamp01(st.k / 0.7));
  }
  return fade(st.t, C.put.release);
}

function consoleFx(live: Live) {
  const rest = live.extras[0] ?? null;
  return (st: FxState) => {
    if (!rest) return;
    const o = padShown(st);
    show(rest, o > 0.01, o);
  };
}

export const CONSOLE_KITS: Kit[] = [
  {
    kind: "game_console",
    moves: [
      {
        id: "video_game",
        group: "idle_time",
        item: "game_console",
        held: "game_pad",
        enter: C.enter,
        loop: C.loop,
        exit: C.exit,
        facing: "free",
        exitBlend: 0.12,
        allow: [
          { body: /^(hips|thigh\.[LR]|spine)$/, part: /^sofa\.(seat|backcushion|pillow|base|back|frame)$/ },
          { body: /^(shin|foot)\.[LR]$/, part: /^sofa\.(seat|base|frame)$/ },
          { body: /^hand\.R$/, part: /^(pad\.|glow\.pad|sofa\.seat)/ },
          { body: /^(forearm|upperArm)\.R$/, part: /^sofa\.pillow$/ },
        ],
        frame: fadeHeld(consoleFrame),
      },
    ],
    fx: consoleFx,
  },
];
