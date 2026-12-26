import type { Vec3 } from "../../../character/pose";
import { FLUTE, fluteOnShelf } from "../../../items/music";
import { toWorld, type Frame } from "../../frame";
import { toFace, type Aim, type Grip, type Hold } from "../../face";
import { nudge } from "../../stance";
import { smooth } from "../../sequence";
import { clamp01 } from "../kit";
import { show } from "../salon/common";
import type { Ctx, FxState, Info, Kit, Live, MoveDef, Phase } from "../types";
import { sway, track } from "./common";
import { SCORES, barBeats, beatAt, loopSeconds } from "./score";
import { STAND_PLAY, heldAs, mix, onHold, restHold, rootQuat, stagePose } from "./standing";

export const FLUTE_MOVE = {
  enter: 4.0,
  exit: 3.4,
  standOff: 0.2,
  grip: { tip: [0, FLUTE.r + FLUTE.lip.t, 0.004], axis: [1, 0, 0], up: [0, 1, 0], grip: [FLUTE.hands.L, 0, 0] } as Grip,
  lips: { point: "mouth", axis: [-1, -0.2, 0.18], up: [0, 1, 0.25], shift: [0, -0.012, 0.002] } as Aim,
  hand: { L: [FLUTE.hands.L, 0.004, -0.014] as Vec3, R: [FLUTE.hands.R, 0.006, 0.016] as Vec3 },
  finger: { pitch: 0.22, roll: 0.14 },
  breath: 0.025,
  pick: 0.06,
  sway: 0.05,
  carry: { at: [0.15, 1.0, 0.3] as Vec3, axis: [-1, 0.1, 0.15] as Vec3 },
  elbow: { L: [0.4, -0.6, 0.6] as Vec3, R: [-1, -0.5, -0.1] as Vec3 },
  wrist: { L: [0.3, -0.9, -0.2] as Vec3, R: [0.3, 0.9, 0.3] as Vec3 },
};

const score = SCORES.flute;

const FINGERS: Record<number, [number, number]> = { 0: [1, 1], 1: [1, 0.6], 2: [1, 0.3], 3: [0.8, 0], 4: [0.6, 0], 5: [0.4, 0], 6: [1, 0.8], 7: [0.3, 0], 8: [0.9, 0.9], 9: [0.7, 0.5], 10: [0.2, 0.3], 11: [0.1, 0.1] };

export function fingering(pitch: number): [number, number] {
  return FINGERS[((Math.round(pitch) % 12) + 12) % 12];
}

export function flutePlay(f: Frame): Hold {
  return toFace(f, FLUTE_MOVE.grip, FLUTE_MOVE.lips);
}

function carry(f: Frame): Hold {
  const C = FLUTE_MOVE.carry;
  const at = toWorld(f, C.at);
  return { at, quat: rootQuat(f, C.axis, [0, 1, 0], [1, 0, 0], [0, 1, 0]), grip: at };
}

function fluteFrame(ctx: Ctx, phase: Phase, t: number, info: Info): Frame {
  const M = FLUTE_MOVE;
  const st = stagePose(ctx, phase, t, info, M.enter, M.exit, M.standOff);
  const s = ctx.spot!;
  const f = st.f;
  const total = score.bars * score.meter;
  const beat = phase === "loop" ? beatAt(score, t) : 0;
  const r = st.raise;
  const phrase = sway(beat, total, 1, 2);
  nudge(f.body, "chest", (-0.03 + M.breath * phrase) * r, sway(beat, total, M.sway) * r, 0);
  nudge(f.body, "head", 0.05 * r, -0.08 * r, 0.06 * r);
  nudge(f.body, "spine", -0.02 * r);
  const rest = fluteOnShelf(s.place.w);
  const shelf = restHold(s, rest.at, rest.rot);
  const play = flutePlay(f);
  const h = r > 0 ? mix(carry(f), play, r) : mix(shelf, carry(f), st.carry);
  const tr = track(score, "L", beat, 0.2);
  const tr2 = track(score, "R", beat, 0.2);
  const cur = (tr.c.since < tr2.c.since ? tr.from : tr2.from) ?? score.notes[0];
  const [fl, fr] = fingering(cur.pitch);
  const press = Math.max(tr.press, tr2.press);
  const reach = phase === "loop" ? 1 : st.reach * st.fade;
  const wl = M.wrist.L;
  const wr = M.wrist.R;
  const lift: Vec3 = [0, M.pick * (1 - Math.max(r, st.carry)), 0];
  const at = (local: Vec3): Vec3 => {
    const q = onHold(h, local);
    return [q[0] + lift[0], q[1] + lift[1], q[2] + lift[2]];
  };
  f.hands.L = { p: at(M.hand.L), w: reach, elbow: M.elbow.L, wrist: [wl[0] * r + M.finger.pitch * fl * press * r, wl[1] * r, wl[2] * r + M.finger.roll * fl * r] };
  f.hands.R = { p: at(M.hand.R), w: reach, elbow: M.elbow.R, wrist: [wr[0] * r + M.finger.pitch * fr * press * r, wr[1] * r, wr[2] * r - M.finger.roll * fr * r] };
  if (st.held > 0.001) f.held = [heldAs("flute", f, h, st.held)];
  return f;
}

export const flute: MoveDef = {
  id: "flute",
  group: "idle_time",
  item: "flute",
  held: "flute",
  enter: FLUTE_MOVE.enter,
  loop: loopSeconds(score),
  exit: FLUTE_MOVE.exit,
  facing: "pose",
  exitBlend: 0.12,
  beats: barBeats(score),
  allow: [{ body: /^(hand|forearm)\.[LR]$/, part: /^(flute|case)\./ }],
  frame: fluteFrame,
};

export function fluteHeld(phase: Phase, t: number, info: Pick<Info, "cut" | "stopped">): number {
  const M = FLUTE_MOVE;
  const R = STAND_PLAY.marks;
  const lift = (k: number) => smooth(clamp01(((k - R.reach) / (R.lift - R.reach) - 0.5) / 0.2));
  if (phase === "loop") return 1;
  if (phase === "enter") return lift(t / M.enter);
  if (info.cut) return info.stopped && info.stopped.phase === "enter" ? lift(info.stopped.t / M.enter) : 1;
  return lift(1 - t / M.exit);
}

export function fluteFx(live: Live) {
  const rest = live.part("flute.rest");
  const arm = live.part("metronome.arm");
  return (st: FxState) => {
    const on = st.move === "flute" && st.phase !== "idle";
    const h = on ? fluteHeld(st.phase as Phase, st.t, { cut: st.cut, stopped: st.stopped }) : 0;
    const k = on && st.phase === "exit" && st.cut ? h * (1 - smooth(clamp01(st.k / 0.7))) : h;
    if (rest) show(rest, 1 - k > 0.01, 1 - k);
    if (arm) arm.rotation.z = on && st.phase === "loop" ? 0.35 * Math.sin((beatAt(score, st.t) / 2) * Math.PI * 2) : 0;
  };
}

export const FLUTE_KIT: Kit = { kind: "flute", moves: [flute], fx: fluteFx };
