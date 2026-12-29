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
  drape?: Record<string, number>;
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
  // A pose's own drape (hair laid out by a move) blends like a joint, from and to none.
  if (a.drape || b.drape) {
    const d: Record<string, number> = {};
    for (const k of new Set([...Object.keys(a.drape ?? {}), ...Object.keys(b.drape ?? {})])) d[k] = (a.drape?.[k] ?? 0) + ((b.drape?.[k] ?? 0) - (a.drape?.[k] ?? 0)) * t;
    out.drape = d;
  }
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

export const GAIT = {
  thigh: 0.34,
  knee: 0.06,
  swingKnee: 0.55,
  kneeLag: 0.6,
  kneeShape: 1.6,
  toe: 0.14,
  toeBase: -0.04,
  arm: 0.26,
  elbow: 0.2,
  elbowSwing: 0.12,
  hipTurn: 0.07,
  chestTurn: -0.1,
  roll: 0.025,
  lean: 0.03,
  bob: 0.02,
  drop: 0.026,
};

export function walkPose(distance: number, amount: number): Pose {
  const p = stand();
  const G = GAIT;
  const ph = (distance / STRIDE) * Math.PI * 2;
  const s = Math.sin(ph);
  const c = Math.cos(ph);
  const a = amount;
  const swing = (v: number) => Math.pow(Math.max(0, v), G.kneeShape);
  add(p, "thigh.L", -G.thigh * s * a);
  add(p, "thigh.R", G.thigh * s * a);
  add(p, "shin.L", (G.knee + G.swingKnee * swing(-Math.cos(ph - G.kneeLag))) * a);
  add(p, "shin.R", (G.knee + G.swingKnee * swing(Math.cos(ph - G.kneeLag))) * a);
  add(p, "foot.L", (G.toe * s + G.toeBase) * a);
  add(p, "foot.R", (-G.toe * s + G.toeBase) * a);
  add(p, "upperArm.L", G.arm * s * a);
  add(p, "upperArm.R", -G.arm * s * a);
  add(p, "forearm.L", (-G.elbow - G.elbowSwing * Math.max(0, -s)) * a);
  add(p, "forearm.R", (-G.elbow - G.elbowSwing * Math.max(0, s)) * a);
  add(p, "hips", 0, G.hipTurn * s * a, G.roll * c * a);
  add(p, "chest", G.lean * a, G.chestTurn * s * a, -G.roll * c * a);
  add(p, "spine", G.lean * a);
  add(p, "head", -G.lean * a, -0.5 * G.chestTurn * s * a);
  p.hips = [0, (-G.drop + G.bob * Math.abs(c)) * a, 0];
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

export const TYPING_ARM = { upper: -0.69, fore: -1.34, wrist: 0.12, inward: 0.26, lean: 0.04 };

function keysPose(p: Pose): void {
  add(p, "spine", TYPING_ARM.lean);
  add(p, "chest", TYPING_ARM.lean * 0.8);
  add(p, "head", 0.16 - TYPING_ARM.lean * 0.5);
  add(p, "neck", 0.08 - TYPING_ARM.lean * 0.5);
  for (const [side, sx] of [["L", 1], ["R", -1]] as const) {
    add(p, `upperArm.${side}`, TYPING_ARM.upper, TYPING_ARM.inward * -sx, -0.06 * sx);
    add(p, `forearm.${side}`, TYPING_ARM.fore, 0.0, 0.0);
    add(p, `hand.${side}`, TYPING_ARM.wrist, 0, 0);
  }
}

function restPose(p: Pose): void {
  add(p, "spine", -0.1);
  add(p, "chest", -0.06);
  for (const [side, sx] of [["L", 1], ["R", -1]] as const) {
    add(p, `upperArm.${side}`, 0.16, -0.12 * sx, -0.02 * sx);
    add(p, `forearm.${side}`, -0.86, 0, 0);
    add(p, `hand.${side}`, 0.15, 0, 0);
  }
}

export function lookUpPose(ct: number): Pose {
  const p = seated();
  restPose(p);
  const gaze = Math.sin(ct * 2.4);
  add(p, "spine", -0.04);
  add(p, "neck", -0.05, -0.06);
  add(p, "head", -0.12, -0.16 + 0.07 * gaze, 0.04 * gaze);
  add(p, "chest", -0.02, -0.04 + 0.02 * gaze, 0);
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
  const reach = Math.max(0, row) * 0.03;
  const t = state.cycleTime;
  for (const [side, sx] of [["L", 1], ["R", -1]] as const) {
    const active = ty.hand === "both" || (ty.hand === "left" ? side === "L" : side === "R");
    const hover = 0.012 * (Math.sin(t * 31 + sx * 1.7) - 1);
    const dip = active ? pulse : 0;
    const lateral = active && ty.hand !== "both" ? (col - (side === "L" ? 2.5 : 8)) * -0.02 * sx : 0;
    add(p, `upperArm.${side}`, -reach * (active ? 1 : 0.3), lateral, 0);
    add(p, `forearm.${side}`, 0.02 * dip + hover, 0, 0);
    add(p, `hand.${side}`, 0.25 * dip + hover, 0, 0);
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

function liftPose(): Pose {
  const p = seated();
  keysPose(p);
  for (const side of ["L", "R"] as const) {
    add(p, `upperArm.${side}`, 0.55);
    add(p, `forearm.${side}`, -0.85);
  }
  return p;
}

function through(a: Pose, b: Pose, k: number): Pose {
  const lift = liftPose();
  return k < 0.5 ? mix(a, lift, smooth(k / 0.5)) : mix(lift, b, smooth((k - 0.5) / 0.5));
}

export function workingPose(state: SequenceState): Pose {
  const ct = state.cycleTime;
  const look = lookUpPose(ct);
  if (state.beat === "look_up") {
    if (ct >= 0.42) return look;
    if (state.cycle === 0) return mix(restSeated(), look, smooth(ct / 0.42));
    return through(typingPose({ ...state, typing: null }), look, ct / 0.42);
  }
  const type = typingPose(state);
  if (state.beat === "idea") {
    const k = (ct - beat(TOOL, "idea")) / (beat(TOOL, "type_fast") - beat(TOOL, "idea"));
    return through(look, type, k);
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
  rig.setGaze?.(gazeOf(pose));
  const j = pose.joints;
  rig.setHang?.(j.hips[0] + j.spine[0] + j.chest[0] + j.neck[0] + j.head[0], j.neck[0] + j.head[0], j.neck[1] + j.head[1]);
  rig.setReach?.(pose.drape);
  rig.settle?.();
}

export const GAZE = { up: 0.35, side: 0.9 };

export function gazeOf(pose: Pose): [number, number] {
  const j = pose.joints;
  const up = -(j.spine[0] + j.chest[0] + j.neck[0] + j.head[0]);
  const side = j.neck[1] + j.head[1];
  return [Math.max(-1, Math.min(1, side / GAZE.side)), Math.max(-1, Math.min(1, up / GAZE.up))];
}
