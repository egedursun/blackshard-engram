import * as THREE from "three";
import type { Vec3 } from "../../../character/pose";
import { bowTips } from "../../../items/archery/models";
import { BOW, BOW_STATES, nockAt } from "../../../items/archery/pane";
import { bodyRot } from "../../face";
import { dirToWorld, solve, toRoot, worldJoint, type Frame, type Held } from "../../frame";
import { reachTo } from "../private/util";

export const ARCHER = {
  reach: 0.575,
  arrowUp: BOW.rest.y + 0.006,
  grip: [0, -0.03, 0.05] as Vec3,
  riser: [0, 0.33, -0.04] as Vec3,
  carryGrip: [0, -0.03, -0.1] as Vec3,
  chin: [-0.12, -0.035, 0.03] as Vec3,
  anchorOut: 0.06,
  low: { ahead: 0.36, down: 0.26, out: 0.2, tilt: 0.08 },
  draw: { back: 0.02, down: 0.05, out: 0.035 },
  follow: { back: 0.05, out: 0.03, down: 0.02 },
  elbowBow: [0.75, -0.65, -0.1] as Vec3,
  elbowDraw: [-0.95, 0.05, -0.3] as Vec3,
  elbowLow: [-0.8, -0.5, 0.35] as Vec3,
  elbowQuiver: [-0.95, -0.45, 0.05] as Vec3,
  elbowRest: [-0.45, -1, -0.35] as Vec3,
  rest: [BOW.rest.x, BOW.rest.y, -0.032] as Vec3,
  fingers: 0.022,
};

const A = ARCHER;
const UP = new THREE.Vector3(0, 1, 0);
const FULL = BOW.draw - 0.044;
const TIPS = BOW_STATES.map((k) => bowTips(k));

export const STRING_KINDS = ["bow.string.upper", "bow.string.lower"] as const;

export function basis(dir: THREE.Vector3): THREE.Quaternion {
  const z = dir.clone().negate();
  const y = UP.clone().sub(z.clone().multiplyScalar(UP.dot(z))).normalize();
  const x = y.clone().cross(z);
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
}

export function v3(p: THREE.Vector3): Vec3 {
  return [p.x, p.y, p.z];
}

export type BowPose = { origin: THREE.Vector3; q: THREE.Quaternion; nock: THREE.Vector3; draw: number };

export function stateOf(draw: number): number {
  let best = 0;
  BOW_STATES.forEach((k, i) => {
    if (Math.abs(k - draw) < Math.abs(BOW_STATES[best] - draw)) best = i;
  });
  return best;
}

export function drawOf(nock: THREE.Vector3): number {
  return THREE.MathUtils.clamp((nock.z - BOW.brace) / (FULL - BOW.brace), 0, 1);
}

export function bowWorld(b: BowPose, local: Vec3 | THREE.Vector3): THREE.Vector3 {
  const v = Array.isArray(local) ? new THREE.Vector3(...local) : local.clone();
  return v.applyQuaternion(b.q).add(b.origin);
}

export function braced(origin: THREE.Vector3, q: THREE.Quaternion): BowPose {
  return { origin, q, nock: nockAt(0), draw: 0 };
}

export function originFor(palm: Vec3, q: THREE.Quaternion): THREE.Vector3 {
  return new THREE.Vector3(...palm).sub(new THREE.Vector3(...A.grip).applyQuaternion(q));
}

export function bowHeld(f: Pick<Frame, "heading">, b: BowPose, strung: boolean, opacity = 1): Held[] {
  const k = stateOf(b.draw);
  const out: Held[] = [{ kind: "recurve", pose: k, hand: null, opacity, at: v3(b.origin), rot: bodyRot({ at: v3(b.origin), quat: b.q, grip: v3(b.origin) }, f.heading) }];
  const nock = bowWorld(b, strung ? b.nock : nockAt(0));
  for (const [i, tip] of TIPS[k].entries()) {
    const a = bowWorld(b, tip);
    const d = nock.clone().sub(a);
    const len = d.length();
    const q = new THREE.Quaternion().setFromUnitVectors(UP, d.clone().normalize());
    const mid = a.clone().addScaledVector(d, 0.5);
    out.push({ kind: STRING_KINDS[i], hand: null, opacity, at: v3(mid), rot: bodyRot({ at: v3(mid), quat: q, grip: v3(mid) }, f.heading), stretch: len });
  }
  return out;
}

export function arrowHeld(f: Pick<Frame, "heading">, nock: THREE.Vector3, dir: THREE.Vector3, opacity = 1, kind = "arrow.engram"): Held {
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, -1), dir.clone().normalize());
  return { kind, hand: null, opacity, at: v3(nock), rot: bodyRot({ at: v3(nock), quat: q, grip: v3(nock) }, f.heading) };
}

export function nockedArrow(f: Pick<Frame, "heading">, b: BowPose, opacity = 1): Held {
  const nock = bowWorld(b, b.nock);
  const rest = bowWorld(b, A.rest);
  return arrowHeld(f, nock, rest.sub(nock), opacity);
}

export function localDir(f: Pick<Frame, "heading">, world: THREE.Vector3): Vec3 {
  const c = Math.cos(f.heading);
  const s = Math.sin(f.heading);
  return [world.x * c - world.z * s, world.y, world.x * s + world.z * c];
}

export type Aim = { chin: THREE.Vector3; dir: THREE.Vector3; side: THREE.Vector3; shoulderL: THREE.Vector3; hips: THREE.Vector3 };

export function aimOf(f: Frame, target: Vec3): Aim {
  const s = solve({ ...f, hands: {} });
  const face = worldJoint(s, "head", A.chin);
  const dir0 = new THREE.Vector3(...target).sub(face).normalize();
  const side = dir0.clone().cross(UP).normalize();
  const chin = face.addScaledVector(side, A.anchorOut);
  const dir = new THREE.Vector3(...target).sub(chin).normalize();
  return { chin, dir, side, shoulderL: worldJoint(s, "upperArm.L"), hips: worldJoint(s, "hips") };
}

function along(a: Aim): THREE.Vector3 {
  const base = a.chin.clone().addScaledVector(UP, -A.arrowUp);
  const from = base.clone().sub(a.shoulderL);
  const bq = from.dot(a.dir);
  const t = -bq + Math.sqrt(Math.max(0, bq * bq - (from.lengthSq() - A.reach * A.reach)));
  return base.addScaledVector(a.dir, t);
}

export function aimedBow(a: Aim, raise: number, draw: number): BowPose {
  const k = THREE.MathUtils.smoothstep(raise, 0, 1);
  const L = A.low;
  const low = a.shoulderL.clone().addScaledVector(a.dir, L.ahead).addScaledVector(UP, -L.down).addScaledVector(a.side, L.out);
  const origin = low.lerp(along(a), k);
  const lowDir = a.dir.clone().addScaledVector(UP, -L.tilt).normalize();
  const q = basis(lowDir).slerp(basis(a.dir), k);
  const anchor = a.chin.clone().sub(origin).applyQuaternion(q.clone().invert());
  const nock = nockAt(0).lerp(anchor, k * THREE.MathUtils.clamp(draw, 0, 1));
  return { origin, q, nock, draw: drawOf(nock) };
}

export function mixGrip(a: Vec3, b: Vec3, k: number): Vec3 {
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
}

export function mixBow(a: BowPose, b: BowPose, k: number, arc = 0): BowPose {
  if (k <= 0) return a;
  if (k >= 1) return b;
  const nock = a.nock.clone().lerp(b.nock, k);
  return { origin: a.origin.clone().lerp(b.origin, k).addScaledVector(UP, arc * Math.sin(Math.PI * k)), q: a.q.clone().slerp(b.q, k), nock, draw: drawOf(nock) };
}

export function holdBow(f: Frame, b: BowPose, w = 1, grip: Vec3 = A.grip): Frame {
  const palm = bowWorld(b, grip);
  reachTo(f, "L", v3(palm), w, { elbow: A.elbowBow, wrist: [0.3, 0.2, -0.9] });
  return f;
}

export function drawElbow(lift: number): Vec3 {
  const k = THREE.MathUtils.smoothstep(lift, 0, 1);
  return [A.elbowLow[0] + (A.elbowDraw[0] - A.elbowLow[0]) * k, A.elbowLow[1] + (A.elbowDraw[1] - A.elbowLow[1]) * k, A.elbowLow[2] + (A.elbowDraw[2] - A.elbowLow[2]) * k];
}

export function drawPalm(a: Aim, b: BowPose, back = 0): THREE.Vector3 {
  const nock = bowWorld(b, b.nock);
  const D = A.draw;
  const F = A.follow;
  return nock
    .clone()
    .addScaledVector(a.dir, -D.back - F.back * back)
    .addScaledVector(UP, -D.down - F.down * back)
    .addScaledVector(a.side, D.out + F.out * back);
}

export function drawHand(f: Frame, a: Aim, b: BowPose, back = 0, w = 1, lift = 1): Frame {
  const nock = bowWorld(b, b.nock);
  const D = A.draw;
  const F = A.follow;
  const p = nock
    .clone()
    .addScaledVector(a.dir, -D.back - F.back * back)
    .addScaledVector(UP, -D.down - F.down * back)
    .addScaledVector(a.side, D.out + F.out * back);
  reachTo(f, "R", v3(p), w, { elbow: drawElbow(lift), wrist: [0, 0.4, 0.9] });
  return f;
}

export function toLocal(f: Pick<Frame, "x" | "y" | "heading">, p: THREE.Vector3): Vec3 {
  return toRoot(f, v3(p));
}

export function upright(f: Pick<Frame, "heading">, lean: number): THREE.Quaternion {
  const fwd = new THREE.Vector3(...dirToWorld(f.heading, [0, 0, 1]));
  const yaw = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, -1), fwd);
  return yaw.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -lean));
}

export function level(f: Pick<Frame, "heading">, lift: number): THREE.Quaternion {
  const fwd = new THREE.Vector3(...dirToWorld(f.heading, [0, 0, 1]));
  const y = fwd.clone().multiplyScalar(Math.cos(lift)).addScaledVector(UP, Math.sin(lift)).normalize();
  const down = UP.clone().negate();
  const z = down.addScaledVector(y, -down.dot(y)).normalize();
  const x = y.clone().cross(z);
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
}
