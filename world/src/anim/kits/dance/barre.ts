import type { Vec3 } from "../../../character/pose";
import { beatsAt, timeOf, type Plan } from "../../../dance/clock";
import { DANCE } from "../../../dance/rules";
import type { Frame } from "../../frame";
import { smooth } from "../../sequence";
import { clamp01 } from "../kit";
import type { Origin, Spot } from "../types";
import { HOME, MOVE, compose, lerp, lerp2, rest, type Body, type Feet, type Side, type V2 } from "./common";

export const BARRE = {
  rail: 1.0,
  inset: 0.05,
  ahead: 0.12,
  grip: 0.6,
  plie: 0.085,
  degage: { front: [-MOVE.first, 0.3] as V2, side: [-0.36, 0.02] as V2, back: [-MOVE.first, -0.28] as V2, lift: 0.035, up: 0.25, out: 0.55, hold: 1.05, home: 1.65 },
  turnout: [0.25, 1.0, 1.25, 2.0],
  close: 0.8,
  turn: 0.8,
  second: [-0.5, 1.28, 0.12] as Vec3,
  low: [-0.22, 0.88, 0.2] as Vec3,
  high: [-0.12, 1.86, 0.08] as Vec3,
  bend: 0.12,
};

const FIRST: Record<Side, V2> = { L: [MOVE.first, 0], R: [-MOVE.first, 0] };

function turnoutYaw(side: Side): number {
  return side === "L" ? MOVE.turnout : -MOVE.turnout;
}

export function railPoint(barre: Spot, from: Origin): Vec3 {
  const b = barre.box;
  const long = b[2] - b[0] >= b[3] - b[1];
  const fw = { x: Math.sin(from.heading), y: Math.cos(from.heading) };
  const px = from.x + fw.x * BARRE.ahead;
  const py = from.y + fw.y * BARRE.ahead;
  if (long) {
    const near = Math.abs(py - b[1]) < Math.abs(py - b[3]) ? b[1] + BARRE.inset : b[3] - BARRE.inset;
    return [Math.min(b[2] - 0.1, Math.max(b[0] + 0.1, px)), BARRE.rail, near];
  }
  const near = Math.abs(px - b[0]) < Math.abs(px - b[2]) ? b[0] + BARRE.inset : b[2] - BARRE.inset;
  return [near, BARRE.rail, Math.min(b[3] - 0.1, Math.max(b[1] + 0.1, py))];
}

function feetAt(plan: Plan, time: number): Feet {
  const w = plan.barre!;
  const q = beatsAt(plan.songs[0], time) - w.from;
  const closing = (time - plan.barreEnd) / BARRE.close;
  const [la, lb, ra, rb] = BARRE.turnout;
  const out: Feet = { L: { p: HOME.L, yaw: 0, lift: 0 }, R: { p: HOME.R, yaw: 0, lift: 0 } };
  for (const [side, a, b, c0] of [["L", la, lb, 0], ["R", ra, rb, 0.5]] as const) {
    const open = clamp01((q - a) / (b - a));
    const shut = clamp01((closing - c0) / 0.5);
    const u = closing > 0 ? shut : open;
    const k = closing > 0 ? 1 - smooth(shut) : smooth(open);
    out[side] = { p: lerp2(HOME[side], FIRST[side], k), yaw: turnoutYaw(side) * k, lift: 0.02 * Math.sin(Math.PI * u) };
  }
  return out;
}

function degage(q: number): { to: V2; e: number } {
  const D = BARRE.degage;
  const unit = Math.floor(q / 2);
  const u = q - unit * 2;
  const to = [D.front, D.side, D.back, D.side][Math.min(3, Math.max(0, unit))];
  const e = u < D.out ? smooth(u / D.out) : u < D.hold ? 1 : u < D.home ? 1 - smooth((u - D.hold) / (D.home - D.hold)) : 0;
  return { to, e };
}

export function barreBody(plan: Plan, time: number): { body: Body; grip: number; arm: number } {
  const w = plan.barre!;
  const s = plan.songs[0];
  const beat = beatsAt(s, time);
  const b = rest();
  b.feet = feetAt(plan, time);
  const inSet = beat >= w.from && beat < w.to;
  const q = inSet ? (beat - w.from) % DANCE.barreSet : -1;
  let arm = 0;
  let armPos = BARRE.second;
  if (time >= timeOf(s, w.from)) {
    const first = beat - w.from < DANCE.barreSet;
    arm = first ? smooth(clamp01((beat - w.from - 2) / 2)) : 1;
    if (time > plan.barreEnd) arm = 1 - smooth(clamp01((time - plan.barreEnd) / BARRE.close));
  }
  if (q >= 4 && q < 20) {
    const k = 0.5 - 0.5 * Math.cos((2 * Math.PI * (q - 4)) / 4);
    b.dip = BARRE.plie * k;
    armPos = [lerp(BARRE.second[0], BARRE.low[0], k), lerp(BARRE.second[1], BARRE.low[1], k), lerp(BARRE.second[2], BARRE.low[2], k)];
    b.knee = { L: [Math.sin(MOVE.turnout), 0.1, Math.cos(MOVE.turnout)], R: [-Math.sin(MOVE.turnout), 0.1, Math.cos(MOVE.turnout)] };
  } else if (q >= 20 && q < 28) {
    const { to, e } = degage(q - 20);
    const D = BARRE.degage;
    const lift = smooth(clamp01(e / D.up));
    const reach = smooth(clamp01((e - D.up * 0.6) / (1 - D.up * 0.6)));
    b.feet.R = { p: lerp2(FIRST.R, to, reach), yaw: turnoutYaw("R"), lift: D.lift * lift };
  } else if (q >= 28) {
    const u = (q - 28) / 4;
    const k = Math.sin(Math.PI * u);
    armPos = [lerp(BARRE.second[0], BARRE.high[0], k), lerp(BARRE.second[1], BARRE.high[1], k), lerp(BARRE.second[2], BARRE.high[2], k)];
    b.roll = BARRE.bend * k;
  }
  b.hands = { R: { p: armPos, elbow: [-0.7, -0.2 + 0.8 * smooth(clamp01((armPos[1] - BARRE.second[1]) / (BARRE.high[1] - BARRE.second[1]))), -0.4] } };
  const grip = smooth(clamp01((time - BARRE.turn) / BARRE.grip)) * (1 - smooth(clamp01((time - plan.barreEnd) / (BARRE.close * 0.6))));
  return { body: b, grip, arm };
}

export function barreFrame(home: Origin, barre: Spot, plan: Plan, time: number, t: number): Frame {
  const { body, grip, arm } = barreBody(plan, time);
  const rail = railPoint(barre, home);
  const f = compose(home, body, t);
  const r = f.hands.R;
  if (r && arm > 1e-3) r.w = arm;
  else delete f.hands.R;
  if (grip > 1e-3) f.hands.L = { p: rail, w: grip, elbow: [0.9, -0.6, 0.2], wrist: [0.4, 0, -0.2] };
  f.look = { p: [home.x + Math.sin(home.heading) * 3, 1.55, home.y + Math.cos(home.heading) * 3], w: 0.4 };
  return f;
}
