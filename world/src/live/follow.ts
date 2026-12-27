import * as THREE from "three";
import { worldJoint, type Solved } from "../anim/frame";
import type { Vec3 } from "../character/pose";
import type { JointName, Rig } from "../character/rig";
import { FOLLOW_EASE, FOLLOW_HEIGHT, ISO, SCREEN_RIGHT, SCREEN_UP, groundTarget } from "../scene/camera";

export type Ball = { joints: JointName[]; at: Vec3; r: number };

export const BODY_BALLS: Ball[] = [
  { joints: ["head"], at: [0, 0.13, 0], r: 0.19 },
  { joints: ["chest"], at: [0, 0.05, 0], r: 0.2 },
  { joints: ["hips"], at: [0, 0, 0], r: 0.17 },
  { joints: ["shin.L", "shin.R"], at: [0, 0, 0], r: 0.1 },
  { joints: ["foot.L", "foot.R"], at: [0, -0.02, 0.04], r: 0.1 },
];

export function centreOf(points: THREE.Vector3[], radii: number[]): THREE.Vector3 {
  let x0 = Infinity;
  let x1 = -Infinity;
  let y0 = Infinity;
  let y1 = -Infinity;
  let depth = 0;
  points.forEach((p, i) => {
    const x = p.dot(SCREEN_RIGHT);
    const y = p.dot(SCREEN_UP);
    x0 = Math.min(x0, x - radii[i]);
    x1 = Math.max(x1, x + radii[i]);
    y0 = Math.min(y0, y - radii[i]);
    y1 = Math.max(y1, y + radii[i]);
    depth += p.dot(ISO) / points.length;
  });
  return new THREE.Vector3().addScaledVector(SCREEN_RIGHT, (x0 + x1) / 2).addScaledVector(SCREEN_UP, (y0 + y1) / 2).addScaledVector(ISO, depth);
}

function ballsCentre(at: (joint: JointName, offset: Vec3) => THREE.Vector3): THREE.Vector3 {
  const points = BODY_BALLS.map((b) => b.joints.reduce((sum, j) => sum.add(at(j, b.at)), new THREE.Vector3()).divideScalar(b.joints.length));
  return centreOf(points, BODY_BALLS.map((b) => b.r));
}

export function solvedCentre(s: Solved): THREE.Vector3 {
  return ballsCentre((j, o) => worldJoint(s, j, o));
}

export function rigCentre(rig: Rig): THREE.Vector3 {
  rig.root.updateMatrixWorld(true);
  return ballsCentre((j, o) => rig.joints[j].localToWorld(new THREE.Vector3(o[0], o[1], o[2])));
}

export function liftOf(at: { x: number; y: number }, centre: THREE.Vector3): THREE.Vector3 {
  return groundTarget(centre, FOLLOW_HEIGHT).sub(groundTarget(new THREE.Vector3(at.x, 0, at.y), FOLLOW_HEIGHT));
}

export function followStep(target: THREE.Vector3, lead: { x: number; y: number }, dt: number, snap: boolean): THREE.Vector3 {
  const goal = groundTarget(new THREE.Vector3(lead.x, 0, lead.y), FOLLOW_HEIGHT);
  if (snap) return target.copy(goal);
  return target.lerp(goal, Math.min(1, dt * FOLLOW_EASE));
}

export const PACE_MAX = 6;
export const BODY_EASE = 2;

export type Pace = { x: number; y: number; vx: number; vy: number; seen: boolean };

export function makePace(): Pace {
  return { x: 0, y: 0, vx: 0, vy: 0, seen: false };
}

export function paceStep(pace: Pace, lead: { x: number; y: number }, dt: number, snap: boolean): Pace {
  if (snap || !pace.seen || dt <= 0) {
    pace.vx = 0;
    pace.vy = 0;
  } else {
    pace.vx = (lead.x - pace.x) / dt;
    pace.vy = (lead.y - pace.y) / dt;
    const speed = Math.hypot(pace.vx, pace.vy);
    if (speed > PACE_MAX) {
      pace.vx *= PACE_MAX / speed;
      pace.vy *= PACE_MAX / speed;
    }
  }
  pace.x = lead.x;
  pace.y = lead.y;
  pace.seen = true;
  return pace;
}

export type Lift = { body: THREE.Vector3; ahead: THREE.Vector3; at: THREE.Vector3 };

export function makeLift(): Lift {
  return { body: new THREE.Vector3(), ahead: new THREE.Vector3(), at: new THREE.Vector3() };
}

export function liftStep(lift: Lift, lead: { x: number; y: number }, centre: THREE.Vector3, pace: Pace, dt: number, snap: boolean): THREE.Vector3 {
  const goal = liftOf(lead, centre);
  if (snap) {
    lift.body.copy(goal);
    lift.ahead.set(0, 0, 0);
  } else {
    const k = Math.min(1, dt * FOLLOW_EASE);
    const ahead = (1 - k) / FOLLOW_EASE;
    lift.body.lerp(goal, Math.min(1, dt * BODY_EASE));
    lift.ahead.lerp(goal.set(pace.vx * ahead, 0, pace.vy * ahead), k);
  }
  return lift.at.copy(lift.body).add(lift.ahead);
}
