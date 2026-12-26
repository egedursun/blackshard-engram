import * as THREE from "three";
import type { Vec3 } from "../../../character/pose";
import { BLOCK } from "../../../character/rig";
import { VIOLIN, violinOnStand, violinPoint } from "../../../items/music";
import { dirToWorld, toWorld, type Frame } from "../../frame";
import type { Hold } from "../../face";
import { nudge } from "../../stance";
import { smooth } from "../../sequence";
import { clamp01, lerp3 } from "../kit";
import { show } from "../salon/common";
import type { Ctx, FxState, Info, Kit, Live, MoveDef, Phase } from "../types";
import { sway } from "./common";
import { SCORES, barBeats, beatAt, cursor, loopSeconds, type Note } from "./score";
import { STAND_PLAY, headPointWorld, heldAs, mix, onHold, placeBy, restHold, rootQuat, stagePose } from "./standing";

const H = BLOCK.head;

export const VIOLIN_MOVE = {
  enter: 4.4,
  exit: 3.8,
  standOff: 0.27,
  chin: [0.045, H.y - H.h / 2 - 0.002, H.z + H.d / 2 - 0.075] as Vec3,
  rest: [VIOLIN.chin.x + 0.02, VIOLIN.chin.y, VIOLIN.body.deep / 2 + VIOLIN.chin.h + 0.002] as Vec3,
  axis: [0.6, 0.16, 0.78] as Vec3,
  up: [-0.45, 0.89, 0.05] as Vec3,
  head: { pitch: 0.16, yaw: 0.34, roll: -0.12 },
  bow: { lane: 0.055, min: 0.1, cross: 0.2, palm: [0.0, 0.05, 0.0] as Vec3, lengths: [0.25, 0.4] as [number, number] },
  left: { below: -0.012, behind: -0.022 },
  open: [76, 69, 62, 55],
  carry: { violin: [0.14, 1.0, 0.28] as Vec3, bow: [-0.2, 0.95, 0.25] as Vec3 },
  elbow: { L: [0.6, -0.9, 0.3] as Vec3, R: [-1, -0.2, -0.2] as Vec3 },
  sway: 0.05,
};

const score = SCORES.violin;

function strokes(): { start: number; dir: 1 | -1; len: number; note: Note }[] {
  const B = VIOLIN_MOVE.bow;
  const out: { start: number; dir: 1 | -1; len: number; note: Note }[] = [];
  let s = B.min;
  for (const note of [...score.notes].sort((a, b) => a.at - b.at)) {
    const dir = note.bow ?? 1;
    const len = note.dur >= 2 ? B.lengths[1] : B.lengths[0];
    out.push({ start: s, dir, len, note });
    s += dir * len;
  }
  return out;
}

const STROKES = strokes();

export function bowAt(beat: number): { s: number; str: number; note: Note } {
  const c = cursor(score, "R", beat);
  const st = STROKES.find((x) => x.note === c.prev) ?? STROKES[0];
  const u = smooth(clamp01(c.since / Math.max(0.2, st.note.dur)));
  return { s: st.start + st.dir * st.len * u, str: st.note.string ?? 1, note: st.note };
}

export function violinPlay(f: Frame): Hold {
  const M = VIOLIN_MOVE;
  const chin = headPointWorld(f, M.chin);
  return placeBy(M.rest, chin, rootQuat(f, M.axis, M.up));
}

function bowHold(f: Frame, v: Hold, s: number, str: number): Hold {
  const M = VIOLIN_MOVE;
  const contact = onHold(v, [VIOLIN.bridge + M.bow.lane, (str - (VIOLIN.strings - 1) / 2) * VIOLIN.spread, VIOLIN.body.deep / 2 + VIOLIN.body.arch + 0.017]);
  const axis = new THREE.Vector3(1, 0, 0).applyQuaternion(v.quat);
  const top = new THREE.Vector3(0, 0, 1).applyQuaternion(v.quat);
  const tilt = (str - (VIOLIN.strings - 1) / 2) * M.bow.cross;
  top.applyAxisAngle(axis, tilt);
  let tip = new THREE.Vector3().crossVectors(top, axis).normalize();
  const right = dirToWorld(f.heading, [-1, 0, 0]);
  if (tip.dot(new THREE.Vector3(...right)) > 0) tip = tip.negate();
  const frog: Vec3 = [contact[0] - tip.x * s, contact[1] - tip.y * s, contact[2] - tip.z * s];
  const x = tip.clone();
  const y = top.clone().addScaledVector(x, -top.dot(x)).normalize();
  const z = new THREE.Vector3().crossVectors(x, y);
  const quat = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
  return { at: frog, quat, grip: frog };
}

function leftGrip(v: Hold, beat: number): Vec3 {
  const M = VIOLIN_MOVE;
  const n = bowAt(beat).note;
  const str = n.string ?? 1;
  const pos = clamp01((n.pitch - M.open[str]) / 24) * 0.5 + 0.05;
  const p = violinPoint(pos, str);
  return onHold(v, [p[0], p[1] + M.left.below, M.left.behind]);
}

function carryViolin(f: Frame): Hold {
  const M = VIOLIN_MOVE;
  const at = toWorld(f, M.carry.violin);
  const q = rootQuat(f, [0.25, 0.9, 0.3], [0, 0, 1]);
  return { at, quat: q, grip: at };
}

function carryBow(f: Frame): Hold {
  const M = VIOLIN_MOVE;
  const at = toWorld(f, M.carry.bow);
  const q = rootQuat(f, [-0.1, 1, 0.15], [-1, 0, 0], [1, 0, 0], [0, 1, 0]);
  return { at, quat: q, grip: at };
}

function violinFrame(ctx: Ctx, phase: Phase, t: number, info: Info): Frame {
  const M = VIOLIN_MOVE;
  const st = stagePose(ctx, phase, t, info, M.enter, M.exit, M.standOff);
  const s = ctx.spot!;
  const f = st.f;
  const total = score.bars * score.meter;
  const beat = phase === "loop" ? beatAt(score, t) : 0;
  const r = st.raise;
  nudge(f.body, "head", M.head.pitch * r, M.head.yaw * r, M.head.roll * r);
  nudge(f.body, "chest", 0.02 * r, sway(beat, total, M.sway) * r, 0);
  nudge(f.body, "spine", 0.03 * r);
  const rest = violinOnStand();
  const vRest = restHold(s, rest.at, rest.rot);
  const bRest = restHold(s, rest.bowAt, rest.bowRot);
  const bow = bowAt(beat);
  const vPlay = violinPlay(f);
  const bPlay = bowHold(f, vPlay, bow.s, bow.str);
  const v = r > 0 ? mix(carryViolin(f), vPlay, r) : mix(vRest, carryViolin(f), st.carry);
  const b = r > 0 ? mix(carryBow(f), bPlay, r) : mix(bRest, carryBow(f), st.carry);
  const w = phase === "loop" ? 1 : st.reach * st.fade;
  const neck = onHold(v, [VIOLIN.body.len / 2 + 0.06, 0, -0.02]);
  const lp = r > 0 ? lerp3(neck, leftGrip(v, beat), r) : neck;
  f.hands.L = { p: lp, w, elbow: M.elbow.L, wrist: [0.2 * r, -1.1 * r, -0.3 * r] };
  f.hands.R = { p: onHold(b, M.bow.palm), w, elbow: M.elbow.R, wrist: [0.3 * r, 1.0 * r, 0.3 * r] };
  if (st.held > 0.001) f.held = [heldAs("violin", f, v, st.held), heldAs("bow", f, b, st.held)];
  if (r > 0) f.look = { p: onHold(v, [0.2, 0, 0.05]), w: 0.5 * r };
  return f;
}

export const violin: MoveDef = {
  id: "violin",
  group: "idle_time",
  item: "violin",
  held: "violin",
  enter: VIOLIN_MOVE.enter,
  loop: loopSeconds(score),
  exit: VIOLIN_MOVE.exit,
  facing: "pose",
  exitBlend: 0.12,
  beats: barBeats(score),
  allow: [{ body: /^(hand|forearm)\.[LR]$/, part: /^(violin|bow)\./ }],
  frame: violinFrame,
};

export function violinHeld(phase: Phase, t: number, info: Pick<Info, "cut" | "stopped">): number {
  const M = VIOLIN_MOVE;
  const R = STAND_PLAY.marks;
  const lift = (k: number) => smooth(clamp01(((k - R.reach) / (R.lift - R.reach) - 0.5) / 0.2));
  if (phase === "loop") return 1;
  if (phase === "enter") return lift(t / M.enter);
  if (info.cut) return info.stopped && info.stopped.phase === "enter" ? lift(info.stopped.t / M.enter) : 1;
  return lift(1 - t / M.exit);
}

export function violinFx(live: Live) {
  const v = live.part("violin.rest");
  const b = live.part("bow.rest");
  return (st: FxState) => {
    const on = st.move === "violin" && st.phase !== "idle";
    const h = on ? violinHeld(st.phase as Phase, st.t, { cut: st.cut, stopped: st.stopped }) : 0;
    const k = on && st.phase === "exit" && st.cut ? h * (1 - smooth(clamp01(st.k / 0.7))) : h;
    for (const o of [v, b]) if (o) show(o, 1 - k > 0.01, 1 - k);
  };
}

export const VIOLIN_KIT: Kit = { kind: "violin", moves: [violin], fx: violinFx };
