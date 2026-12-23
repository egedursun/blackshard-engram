import { beat, cycleSeconds } from "../anim/animations";
import { smooth, type SequenceState } from "../anim/sequence";
import { KEY_COLUMNS, SPACE_KEY, TOOL } from "../anim/typing";
import { CHAIR_BACK_OFFSET, SEAT_HEIGHT } from "../items/typewriter";
import { DIM, JOINTS, type JointName, type Rig } from "./rig";

export const PELVIS_DROP = 0.112;
export const SEATED_HIPS = SEAT_HEIGHT + PELVIS_DROP + 0.012 - DIM.hipHeight;

export type Vec3 = [number, number, number];

export type Pose = {
  joints: Record<JointName, Vec3>;
  hips: Vec3;
};

export const STRIDE = 2.0 * cycleSeconds("walk");

export function emptyPose(): Pose {
  const joints = {} as Record<JointName, Vec3>;
  for (const n of JOINTS) joints[n] = [0, 0, 0];
  return { joints, hips: [0, 0, 0] };
}

export function mix(a: Pose, b: Pose, t: number): Pose {
  const out = emptyPose();
  for (const n of JOINTS) {
    const x = a.joints[n];
    const y = b.joints[n];
    out.joints[n] = [x[0] + (y[0] - x[0]) * t, x[1] + (y[1] - x[1]) * t, x[2] + (y[2] - x[2]) * t];
  }
  out.hips = [a.hips[0] + (b.hips[0] - a.hips[0]) * t, a.hips[1] + (b.hips[1] - a.hips[1]) * t, a.hips[2] + (b.hips[2] - a.hips[2]) * t];
  return out;
}

function add(p: Pose, n: JointName, x: number, y = 0, z = 0): void {
  const j = p.joints[n];
  j[0] += x;
  j[1] += y;
  j[2] += z;
}

function stand(): Pose {
  const p = emptyPose();
  add(p, "upperArm.L", 0.02, 0, 0.1);
  add(p, "upperArm.R", 0.02, 0, -0.1);
  add(p, "forearm.L", -0.16);
  add(p, "forearm.R", -0.16);
  add(p, "hand.L", 0, 0, -0.05);
  add(p, "hand.R", 0, 0, 0.05);
  return p;
}

export function idlePose(t: number): Pose {
  const p = stand();
  const breath = Math.sin((t / 4.2) * Math.PI * 2);
  const loop = cycleSeconds("idle");
  const w = Math.sin(((t % (loop * 2)) / (loop * 2)) * Math.PI * 2);
  const weight = Math.sign(w) * smooth(Math.min(1, Math.abs(w) * 2.2));
  add(p, "chest", -0.012 * breath);
  add(p, "neck", 0.01 * breath);
  add(p, "upperArm.L", 0, 0, 0.012 * (breath + 1));
  add(p, "upperArm.R", 0, 0, -0.012 * (breath + 1));
  p.hips = [0.028 * weight, 0.004 * breath - 0.006 * Math.abs(weight), 0];
  add(p, "hips", 0, 0, -0.035 * weight);
  add(p, "spine", 0, 0, 0.02 * weight);
  add(p, "chest", 0, 0, 0.022 * weight);
  add(p, "neck", 0, 0, -0.006 * weight);
  add(p, "head", 0, 0.05 * Math.sin((t / 7.3) * Math.PI * 2), -0.012 * weight);
  const loose = Math.max(0, -weight);
  const loose2 = Math.max(0, weight);
  add(p, "thigh.L", -0.06 * loose, 0.04 * loose, 0.035 * weight);
  add(p, "shin.L", 0.14 * loose);
  add(p, "foot.L", -0.08 * loose);
  add(p, "thigh.R", -0.06 * loose2, -0.04 * loose2, 0.035 * weight);
  add(p, "shin.R", 0.14 * loose2);
  add(p, "foot.R", -0.08 * loose2);
  return p;
}

export function walkPose(distance: number, amount: number): Pose {
  const p = stand();
  const ph = (distance / STRIDE) * Math.PI * 2;
  const s = Math.sin(ph);
  const c = Math.cos(ph);
  const a = amount;
  add(p, "thigh.L", -0.48 * s * a);
  add(p, "thigh.R", 0.48 * s * a);
  add(p, "shin.L", (0.2 + 0.55 * Math.max(0, -Math.cos(ph - 0.6))) * a);
  add(p, "shin.R", (0.2 + 0.55 * Math.max(0, Math.cos(ph - 0.6))) * a);
  add(p, "foot.L", (0.2 * s - 0.1) * a);
  add(p, "foot.R", (-0.2 * s - 0.1) * a);
  add(p, "upperArm.L", 0.42 * s * a);
  add(p, "upperArm.R", -0.42 * s * a);
  add(p, "forearm.L", (-0.25 - 0.2 * Math.max(0, -s)) * a);
  add(p, "forearm.R", (-0.25 - 0.2 * Math.max(0, s)) * a);
  add(p, "hips", 0, 0.08 * s * a, 0);
  add(p, "chest", 0.05 * a, -0.12 * s * a, 0);
  add(p, "spine", 0.03 * a);
  add(p, "head", -0.03 * a, 0.04 * s * a);
  p.hips = [0, (-0.035 + 0.03 * Math.abs(c)) * a, 0];
  return p;
}

function seated(): Pose {
  const p = stand();
  p.hips = [0, SEATED_HIPS, -CHAIR_BACK_OFFSET];
  add(p, "thigh.L", -Math.PI / 2, -0.07);
  add(p, "thigh.R", -Math.PI / 2, 0.07);
  add(p, "shin.L", Math.PI / 2);
  add(p, "shin.R", Math.PI / 2);
  add(p, "spine", 0.04);
  return p;
}

function keysPose(p: Pose): void {
  add(p, "spine", 0.06);
  add(p, "chest", 0.05);
  add(p, "head", 0.16);
  add(p, "neck", 0.08);
  for (const [side, sx] of [["L", 1], ["R", -1]] as const) {
    add(p, `upperArm.${side}`, -0.76, -0.26 * sx, -0.06 * sx);
    add(p, `forearm.${side}`, -0.92, 0.0, 0.0);
    add(p, `hand.${side}`, 0.42, 0, 0);
  }
}

function restPose(p: Pose): void {
  add(p, "spine", -0.1);
  add(p, "chest", -0.06);
  for (const [side, sx] of [["L", 1], ["R", -1]] as const) {
    add(p, `upperArm.${side}`, -0.14, -0.12 * sx, -0.02 * sx);
    add(p, `forearm.${side}`, -0.82, 0, 0);
    add(p, `hand.${side}`, 0.25, 0, 0);
  }
}

export function lookUpPose(ct: number): Pose {
  const p = seated();
  restPose(p);
  const gaze = Math.sin(ct * 2.4);
  add(p, "spine", -0.06);
  add(p, "neck", -0.2, -0.12);
  add(p, "head", -0.62, -0.38 + 0.14 * gaze, 0.05 * gaze);
  add(p, "chest", 0, -0.08 + 0.03 * gaze, 0);
  return p;
}

export function typingPose(state: SequenceState): Pose {
  const p = seated();
  keysPose(p);
  const ty = state.typing;
  if (!ty) return p;
  const pulse = Number.isFinite(ty.sinceStroke) ? Math.exp(-ty.sinceStroke / 0.028) : 0;
  const col = ty.key >= 0 && ty.key !== SPACE_KEY ? ty.key % KEY_COLUMNS : 5;
  const row = ty.key >= 0 && ty.key !== SPACE_KEY ? Math.floor(ty.key / KEY_COLUMNS) : -1;
  const reach = (row - 1.5) * 0.05;
  const t = state.cycleTime;
  for (const [side, sx] of [["L", 1], ["R", -1]] as const) {
    const active = ty.hand === "both" || (ty.hand === "left" ? side === "L" : side === "R");
    const hover = 0.04 * Math.sin(t * 31 + sx * 1.7);
    const dip = active ? pulse : 0;
    const lateral = active && ty.hand !== "both" ? (col - (side === "L" ? 2.5 : 8)) * -0.03 * sx : 0;
    add(p, `upperArm.${side}`, -reach * (active ? 1 : 0.3), lateral, 0);
    add(p, `forearm.${side}`, 0.1 * dip + hover, 0, 0);
    add(p, `hand.${side}`, 0.35 * dip + hover * 0.5, 0, 0);
  }
  add(p, "head", 0.03 * Math.sin(t * 9), 0.06 * Math.sin(t * 2.3), 0);
  add(p, "chest", 0.015 * pulse, 0.02 * Math.sin(t * 4.1), 0);
  if (ty.returning > 0) {
    const r = ty.returning;
    const reachUp = Math.sin(r * Math.PI);
    const sweep = 0.3 - 0.85 * smooth(r / 0.8);
    add(p, "upperArm.L", -0.3 * reachUp, sweep * reachUp, 0.3 * reachUp);
    add(p, "forearm.L", -0.25 * reachUp, 0, 0);
    add(p, "chest", -0.03 * reachUp, 0.07 * reachUp, 0);
    add(p, "head", -0.04 * reachUp, 0.18 * reachUp, 0);
  }
  return p;
}

export function workingPose(state: SequenceState): Pose {
  const ct = state.cycleTime;
  const look = lookUpPose(ct);
  if (state.beat === "look_up") {
    if (ct >= 0.42) return look;
    const from = state.cycle === 0 ? restSeated() : typingPose({ ...state, typing: null });
    return mix(from, look, smooth(ct / 0.42));
  }
  const type = typingPose(state);
  if (state.beat === "idea") {
    const f = smooth((ct - beat(TOOL, "idea")) / (beat(TOOL, "type_fast") - beat(TOOL, "idea")));
    return mix(look, type, f);
  }
  return type;
}

function restSeated(): Pose {
  const p = seated();
  restPose(p);
  return p;
}

export function sittingPose(state: SequenceState): Pose {
  if (state.sit <= 0) {
    const step = state.stride;
    const p = idlePose(state.time);
    const k = Math.sin((state.phaseTime / 0.45) * Math.PI * 2);
    add(p, "thigh.L", -0.35 * step * Math.max(0, k));
    add(p, "shin.L", 0.6 * step * Math.max(0, k));
    add(p, "thigh.R", -0.35 * step * Math.max(0, -k));
    add(p, "shin.R", 0.6 * step * Math.max(0, -k));
    return p;
  }
  const s = state.sit;
  const p = mix(idlePose(state.time), restSeated(), s);
  const bend = Math.sin(s * Math.PI);
  add(p, "spine", 0.35 * bend);
  add(p, "chest", 0.1 * bend);
  add(p, "head", -0.15 * bend);
  for (const side of ["L", "R"] as const) {
    add(p, `upperArm.${side}`, -0.3 * bend);
  }
  return p;
}

export function poseFor(state: SequenceState): Pose {
  switch (state.phase) {
    case "idle":
    case "teleporting":
      return idlePose(state.time);
    case "walking": {
      const w = walkPose(state.walkDistance, state.stride);
      return state.stride < 1 ? mix(idlePose(state.time), w, smooth(state.stride * 1.4)) : w;
    }
    case "sitting":
      return sittingPose(state);
    case "working":
      return workingPose(state);
  }
}

export function applyPose(rig: Rig, pose: Pose): void {
  for (const n of JOINTS) {
    const r = pose.joints[n];
    rig.joints[n].rotation.set(r[0], r[1], r[2]);
  }
  const h = rig.joints.hips;
  h.position.set(pose.hips[0], 0.95 + pose.hips[1], pose.hips[2]);
}
