import type { Vec3 } from "../../../character/pose";
import { SOFA_SEAT } from "../../../items/salon";
import { TV_TIMES, remoteSpot, screenLocal } from "../../../items/tv";
import { forwardOf } from "../../../layout";
import { clonePose, type Frame } from "../../frame";
import { nudge } from "../../stance";
import { add3, body, bump, held, lerp3, spotOf, type Seat } from "../kit";
import type { Ctx, FxState, Info, Live, MoveDef, Phase, Spot } from "../types";
import { FADE, fadeIn, grip, seatedOn, show, sitDown, sm, standAt, standUp } from "./common";

export const TVK = {
  enter: TV_TIMES.enter,
  loop: TV_TIMES.loop,
  exit: TV_TIMES.exit,
  seat: 0.0,
  rest: 0.5,
  front: 0.42,
  pick: { bow: [0.0, 0.45] as [number, number], reach: [0.15, 0.5] as [number, number], grab: 0.55, lift: [0.6, 1.1] as [number, number], rise: [0.8, 1.3] as [number, number], step: [0.0, 1.35] as [number, number], end: 1.4 },
  step: 0.16,
  hinge: { hips: 1.0, spine: 0.2, chest: 0.12, head: -0.3, drop: 0.15, back: 0.18 },
  cut: { fade: [0.0, 0.5] as [number, number], back: [0.6, 1.0] as [number, number], hand: [0.2, 0.8] as [number, number] },
  sit: [1.4, 3.6] as [number, number],
  aims: [
    [4.0, 4.9],
    [5.2, 6.0],
  ] as [number, number][],
  presses: [TV_TIMES.on, TV_TIMES.zap],
  off: { aim: [0.0, 0.7] as [number, number], press: TV_TIMES.off },
  rise: [0.7, 2.6] as [number, number],
  put: { bow: [2.6, 3.0] as [number, number], release: 3.15, back: [3.3, 3.6] as [number, number] },
  lap: { side: -0.14, up: 0.08, ahead: 0.27 },
  aim: { side: -0.14, up: 0.34, ahead: 0.5 },
  palm: { up: 0.012 },
  tilt: 0.17,
  hold: { rest: 0.04, rot: [0, 0, 0] as Vec3 },
};

function seatOf(s: Spot): Seat {
  const f = forwardOf(s.poseLook);
  return { x: s.pose.x + f.x * TVK.seat, y: s.pose.y + f.y * TVK.seat, heading: s.poseLook, height: SOFA_SEAT, feet: TVK.rest };
}

function remoteAt(): Vec3 {
  const r = remoteSpot();
  return [r.x, r.y + 0.01, r.z];
}

function screenAt(s: Spot): Vec3 {
  const [x, y, z] = screenLocal();
  return s.model(x, y, z);
}

function lapPoint(f: Frame): Vec3 {
  return body(f, [TVK.lap.side, f.body.hips[1] + 0.95 + TVK.lap.up, TVK.lap.ahead]);
}

function chestPoint(f: Frame): Vec3 {
  return body(f, [TVK.lap.side, 1.05 + f.body.hips[1], 0.28]);
}

function aimPoint(f: Frame): Vec3 {
  return body(f, [TVK.aim.side, f.body.hips[1] + 0.95 + TVK.aim.up, TVK.aim.ahead]);
}

function aimK(t: number, spans: [number, number][]): number {
  for (const [a, b] of spans) if (t >= a && t <= b) return Math.min(sm(t, a, a + (b - a) * 0.35), 1 - sm(t, b - (b - a) * 0.35, b));
  return 0;
}

function hinge(f: Frame, k: number): Frame {
  const H = TVK.hinge;
  f.body = clonePose(f.body);
  nudge(f.body, "hips", H.hips * k);
  nudge(f.body, "spine", H.spine * k);
  nudge(f.body, "chest", H.chest * k);
  nudge(f.body, "head", H.head * k);
  f.body.hips = [f.body.hips[0], f.body.hips[1] - H.drop * k, f.body.hips[2] - H.back * k];
  return f;
}

function leaning(s: Spot, k: number, out: number, t: number): Frame {
  const fw = forwardOf(s.look);
  return hinge(standAt({ x: s.stand.x + fw.x * TVK.step * out, y: s.stand.y + fw.y * TVK.step * out }, s.look, t), k);
}

function holding(f: Frame, p: Vec3, aim: number, o = 1): Frame {
  f.hands.R = grip(p, { elbow: [-0.7, -1, -0.2], wrist: [0, 0, 0.2] });
  f.held = [held("remote", "R", o, { rot: [TVK.hold.rot[0] - TVK.tilt * aim, 0, 0] })];
  return f;
}

function watching(s: Spot, t: number, aim = 0): Frame {
  const f = seatedOn(seatOf(s), t);
  nudge(f.body, "head", 0.06);
  const p = lerp3(lapPoint(f), aimPoint(f), aim);
  holding(f, p, aim);
  f.look = { p: screenAt(s), w: 0.9 };
  return f;
}

function pickUp(s: Spot, k: number, t: number): Frame {
  const P = TVK.pick;
  const f = leaning(s, Math.min(sm(k, P.bow[0], P.bow[1]), 1 - sm(k, P.rise[0], P.rise[1])), bump(k, P.step[0], P.step[1], 0.4), t);
  const table = remoteAt();
  const chest = chestPoint(f);
  const reach = sm(k, P.reach[0], P.reach[1]);
  const lifted = sm(k, P.lift[0], P.lift[1]);
  const p = k < P.grab ? lerp3(f.hands.R?.p ?? chest, add3(table, [0, TVK.palm.up, 0]), reach) : lerp3(add3(table, [0, TVK.palm.up, 0]), chest, lifted);
  if (k < P.grab) f.hands.R = grip(p, { w: reach, elbow: [-0.7, -1, -0.2], wrist: [0, 0, 0.3] });
  else holding(f, p, 0, fadeIn(k, P.grab));
  f.look = { p: table, w: 0.8 * (1 - lifted) };
  return f;
}

function cutFrame(s: Spot, seat: Seat, stand: Frame, t: number, st: Info["stopped"]): Frame {
  const C = TVK.cut;
  const k = t / TVK.exit;
  const fade = 1 - sm(k, C.fade[0], C.fade[1]);
  if (st?.phase === "enter" && st.t < TVK.pick.grab) return pickUp(s, st.t * (1 - k), t);
  if (st?.phase === "enter" && st.t < TVK.pick.end) {
    const f = pickUp(s, st.t + (TVK.pick.end - st.t) * k, t);
    f.held = f.held.map((h) => ({ ...h, opacity: h.opacity * fade }));
    return f;
  }
  const from = st?.phase === "enter" && st.t < TVK.sit[1] ? (st.t - TVK.sit[0]) / (TVK.sit[1] - TVK.sit[0]) : 1;
  const f = standUp(stand, seat, 1 - from * (1 - k), t, TVK.front);
  return holding(f, lerp3(lapPoint(f), chestPoint(f), sm(k, C.hand[0], C.hand[1])), 0, fade);
}

function tvFrame(ctx: Ctx, phase: Phase, t: number, info: Info): Frame {
  const s = spotOf(ctx);
  const seat = seatOf(s);
  const stand = standAt(s.stand, s.look, t);
  if (phase === "loop") return watching(s, t);
  if (phase === "enter") {
    if (t < TVK.pick.end) return pickUp(s, t, t);
    if (t < TVK.sit[1]) {
      const k = (t - TVK.sit[0]) / (TVK.sit[1] - TVK.sit[0]);
      const f = sitDown(stand, seat, k, t, TVK.front);
      const p = lerp3(chestPoint(f), lapPoint(f), sm(k, 0.7, 1));
      return holding(f, p, 0);
    }
    return watching(s, t, aimK(t, TVK.aims));
  }
  const st = info.stopped;
  if (info.cut) return cutFrame(s, seat, stand, t, st);
  if (t < TVK.rise[0]) return watching(s, t, info.cut ? 0 : aimK(t, [TVK.off.aim]));
  if (t < TVK.rise[1]) {
    const k = (t - TVK.rise[0]) / (TVK.rise[1] - TVK.rise[0]);
    const f = standUp(stand, seat, k, t, TVK.front);
    return holding(f, lerp3(lapPoint(f), chestPoint(f), sm(k, 0.1, 0.6)), 0);
  }
  const P = TVK.put;
  const down = Math.min(sm(t, P.bow[0], P.bow[1]), 1 - sm(t, P.back[0], P.back[1]));
  const f = leaning(s, down, down, t);
  const table = add3(remoteAt(), [0, TVK.palm.up, 0]);
  const chest = chestPoint(f);
  if (t < P.release + FADE) holding(f, lerp3(chest, table, sm(t, P.bow[0], P.release)), 0, 1 - fadeIn(t, P.release));
  else f.hands.R = grip(lerp3(table, chest, sm(t, P.back[0], P.back[1])), { w: 1 - sm(t, P.back[0], P.back[1]), elbow: [-0.7, -1, -0.2], wrist: [0, 0, 0.3] });
  f.look = { p: table, w: 0.7 * down };
  return f;
}

export const tv: MoveDef = {
  id: "tv",
  group: "idle_time",
  item: "tv",
  held: "remote",
  enter: TVK.enter,
  loop: TVK.loop,
  exit: TVK.exit,
  facing: "free",
  face: 1,
  allow: [
    { body: /^(hips|thigh\.[LR]|spine)$/, part: /^sofa\.(seat|backcushion|pillow|sidecushion|base|back|roll)$/ },
    { body: /^(shin|foot)\.[LR]$/, part: /^sofa\.(seat|base)$/ },
    { body: /^hand\.R$/, part: /^(tv\.remote.*|ctable\.(top|inlay))$/ },
  ],
  frame: tvFrame,
};

export function remoteShown(st: FxState): number {
  if (st.move !== "tv" || st.phase === "idle") return 1;
  if (st.phase === "enter") return 1 - fadeIn(st.t, TVK.pick.grab);
  if (st.phase === "loop") return 0;
  if (st.cut) {
    const from = st.stopped?.phase === "enter" ? 1 - fadeIn(st.stopped.t, TVK.pick.grab) : 0;
    return from + (1 - from) * sm(st.k, TVK.cut.back[0], TVK.cut.back[1]);
  }
  return fadeIn(st.t, TVK.put.release);
}

export function tvFx(live: Live) {
  const remote = live.part("tv.remote");
  return (st: FxState) => {
    if (!remote) return;
    const o = remoteShown(st);
    show(remote, o > 0.01, o);
  };
}
