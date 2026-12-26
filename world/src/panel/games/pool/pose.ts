import * as THREE from "three";
import { emptyPose, mix, type Pose } from "../../../character/pose";
import type { JointName } from "../../../character/rig";
import { ANKLE, LEG_LOWER, LEG_UPPER, aimHead, fk, jointPoint, palmPoint, solveArm, solveLeg, type Skeleton } from "../../../anim/ik";
import { REST, STANCE, TABLE } from "./rules";

export type Mode = "bridge" | "rest";

export type Stance = {
  mode: Mode;
  base: Pose;
  root: THREE.Vector3;
  yaw: number;
  ball: THREE.Vector3;
  dir: THREE.Vector3;
  along: THREE.Vector3;
  elevation: number;
  grip: number;
  bridge: THREE.Vector3;
  rest: { head: THREE.Vector3; handle: THREE.Vector3 } | null;
  score: number;
};

export type Posed = { pose: Pose; root: THREE.Vector3; yaw: number; tip: THREE.Vector3; dir: THREE.Vector3; reach: number };

const up = new THREE.Vector3(0, 1, 0);
const OUT_X = TABLE.w / 2 + TABLE.cushion + TABLE.rail;
const OUT_Z = TABLE.h / 2 + TABLE.cushion + TABLE.rail;
const IN_X = TABLE.w / 2;
const IN_Z = TABLE.h / 2;
const CUSH_X = TABLE.w / 2 + TABLE.cushion;
const CUSH_Z = TABLE.h / 2 + TABLE.cushion;

const copy = (p: Pose): Pose => mix(p, p, 0);

const HIP = jointPoint(fk(emptyPose()), "hips", [0, 0, 0]).y;

export function surfaceAt(x: number, z: number): number | null {
  const ax = Math.abs(x);
  const az = Math.abs(z);
  if (ax > OUT_X || az > OUT_Z) return null;
  if (ax <= IN_X && az <= IN_Z) return 0;
  if (ax <= CUSH_X && az <= CUSH_Z) return TABLE.cushionTop;
  return TABLE.railTop;
}

const BED = -0.06 - TABLE.apron;
const LEG_X = TABLE.w / 2 - 0.12;
const LEG_Z = TABLE.h / 2 - 0.02;

function underBed(x: number, z: number, y: number, r: number): boolean {
  if (y + r >= BED) return false;
  const half = TABLE.leg / 2 + r;
  return Math.abs(Math.abs(x) - LEG_X) > half || Math.abs(Math.abs(z) - LEG_Z) > half;
}

export function clearance(p: THREE.Vector3, r: number): number {
  let worst = Infinity;
  for (const [dx, dz] of [
    [0, 0],
    [r, 0],
    [-r, 0],
    [0, r],
    [0, -r],
  ]) {
    const s = surfaceAt(p.x + dx, p.z + dz);
    if (s === null || underBed(p.x + dx, p.z + dz, p.y, r)) continue;
    worst = Math.min(worst, p.y - r - s);
  }
  return worst;
}

const PROBES: [JointName, [number, number, number], number][] = [
  ["hips", [0, 0, 0], 0.13],
  ["hips", [0, -0.08, 0.02], 0.13],
  ["spine", [0, 0.06, 0], 0.12],
  ["chest", [0, 0.12, 0], 0.15],
  ["neck", [0, 0.05, 0], 0.07],
  ["head", [0, 0.1, 0.02], 0.13],
  ["head", [0, 0.02, 0.07], 0.09],
  ["upperArm.L", [0, -0.13, 0], 0.07],
  ["upperArm.R", [0, -0.13, 0], 0.07],
  ["forearm.R", [0, -0.12, 0], 0.06],
  ["forearm.L", [0, -0.05, 0], 0.05],
  ["forearm.L", [0, -0.18, 0], 0.045],
  ["forearm.L", [0, -0.24, 0], 0.045],
  ["hand.L", [0, -0.03, 0], 0.035],
  ["forearm.R", [0, -0.22, 0], 0.045],
  ["forearm.R", [0, -0.26, 0], 0.045],
  ["hand.R", [0, -0.04, 0], 0.04],
  ["hand.R", [0, -0.09, 0], 0.045],
  ["thigh.L", [0, -0.05, 0], 0.11],
  ["thigh.R", [0, -0.05, 0], 0.11],
  ["thigh.L", [0, -0.25, 0], 0.1],
  ["thigh.R", [0, -0.25, 0], 0.1],
  ["thigh.L", [0, -0.38, 0], 0.09],
  ["thigh.R", [0, -0.38, 0], 0.09],
  ["shin.L", [0, -0.02, 0.02], 0.1],
  ["shin.R", [0, -0.02, 0.02], 0.1],
  ["shin.L", [0, -0.25, 0], 0.08],
  ["shin.R", [0, -0.25, 0], 0.08],
  ["shin.L", [0, -0.4, 0], 0.07],
  ["shin.R", [0, -0.4, 0], 0.07],
  ["foot.L", [0, -0.03, 0.04], 0.07],
  ["foot.R", [0, -0.03, 0.04], 0.07],
  ["foot.L", [0, -0.03, 0.12], 0.06],
  ["foot.R", [0, -0.03, 0.12], 0.06],
];

export function bodyClearance(sk: Skeleton, world: THREE.Matrix4): number {
  let worst = Infinity;
  for (const [j, off, r] of PROBES) {
    const p = jointPoint(sk, j, off).applyMatrix4(world);
    worst = Math.min(worst, clearance(p, r));
  }
  return worst;
}

function outerDistance(ball: THREE.Vector3, dir: THREE.Vector3): number {
  const back = dir.clone().negate();
  let t = Infinity;
  if (back.x > 1e-6) t = Math.min(t, (OUT_X - ball.x) / back.x);
  if (back.x < -1e-6) t = Math.min(t, (-OUT_X - ball.x) / back.x);
  if (back.z > 1e-6) t = Math.min(t, (OUT_Z - ball.z) / back.z);
  if (back.z < -1e-6) t = Math.min(t, (-OUT_Z - ball.z) / back.z);
  return t;
}

function innerDistance(ball: THREE.Vector3, dir: THREE.Vector3): number {
  const back = dir.clone().negate();
  let t = Infinity;
  if (back.x > 1e-6) t = Math.min(t, (IN_X - ball.x) / back.x);
  if (back.x < -1e-6) t = Math.min(t, (-IN_X - ball.x) / back.x);
  if (back.z > 1e-6) t = Math.min(t, (IN_Z - ball.z) / back.z);
  if (back.z < -1e-6) t = Math.min(t, (-IN_Z - ball.z) / back.z);
  return t;
}

function cueElevation(ball: THREE.Vector3, dir: THREE.Vector3, base: number): number {
  const t = innerDistance(ball, dir);
  const over = TABLE.railTop + STANCE.cueClear - ball.y;
  const need = THREE.MathUtils.radToDeg(Math.atan2(over, Math.max(0.02, t + TABLE.cushion + TABLE.rail * 0.6)));
  return Math.max(base, need);
}

function alongOf(dir: THREE.Vector3, elevDeg: number): THREE.Vector3 {
  const e = THREE.MathUtils.degToRad(elevDeg);
  return dir.clone().multiplyScalar(Math.cos(e)).addScaledVector(up, -Math.sin(e)).normalize();
}

function frame(root: THREE.Vector3, yaw: number): { world: THREE.Matrix4; inv: THREE.Matrix4 } {
  const world = new THREE.Matrix4().compose(root, new THREE.Quaternion().setFromAxisAngle(up, yaw), new THREE.Vector3(1, 1, 1));
  return { world, inv: world.clone().invert() };
}

function bend(pose: Pose, lean: number, open: number, square: number, neck: number, head: number, drop: number, back: number, spine: number, chest: number): void {
  const q = new THREE.Quaternion().setFromAxisAngle(up, -open * square).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), lean));
  const e = new THREE.Euler().setFromQuaternion(q, "XYZ");
  pose.hips = [0, drop, back];
  pose.joints.hips = [e.x, e.y, e.z];
  pose.joints.spine = [spine, 0, 0];
  pose.joints.chest = [chest, 0, 0];
  pose.joints.neck = [neck, 0, 0];
  pose.joints.head = [head, 0, 0];
}

function tipOf(ball: THREE.Vector3, along: THREE.Vector3, stroke: number): THREE.Vector3 {
  const off = stroke < 0 ? stroke * STANCE.back : stroke * STANCE.through;
  return ball.clone().addScaledVector(along, -(TABLE.ball + STANCE.tipGap - off));
}

export function stanceFor(ball: THREE.Vector3, dir2: THREE.Vector2): Stance {
  const S = STANCE;
  const dir = new THREE.Vector3(dir2.x, 0, dir2.y).normalize();
  const left = new THREE.Vector3().crossVectors(up, dir).normalize();
  const floor = ball.y - TABLE.ball - TABLE.height;
  const out = outerDistance(ball, dir);
  const base = cueElevation(ball, dir, S.elevation);
  const railLen = innerDistance(ball, dir) + TABLE.cushion + TABLE.rail * S.railBridge.at;
  const option = (len: number, elevation: number, onRail: boolean) => {
    const along = alongOf(dir, elevation);
    return { len, elevation, along, tip: tipOf(ball, along, 0), onRail };
  };
  const options = (lens: number[]) => {
    const list = lens.map((len) => option(len, base, false));
    if (railLen <= S.railBridge.max) list.push(option(railLen, Math.max(base, THREE.MathUtils.radToDeg(Math.atan2(TABLE.railTop + S.palmUp + S.railBridge.rest - ball.y, railLen))), true));
    return list;
  };
  const elbowR = dir.clone().multiplyScalar(-0.4).addScaledVector(up, 1).addScaledVector(left, -0.3);
  for (const tier of S.tiers) {
    if (out > tier.reach) continue;
    let best: Stance | null = null;
    const toe = Math.asin(Math.min(1, tier.heel / S.toeLength));
    for (const [open, side] of S.sets)
    for (const lean of best ? [] : tier.leans)
    for (const height of tier.heights)
      for (let extra = tier.backs[0]; extra <= tier.backs[1] + 1e-9; extra += tier.backs[2]) {
        const k = lean / S.lean.hips;
        const yaw = Math.atan2(dir.x, dir.z) + open;
        const root = ball.clone().addScaledVector(dir, -(out + extra)).addScaledVector(left, side).setY(height === null ? floor : floor + height - HIP);
        const { world, inv } = frame(root, yaw);
        const local = (v: THREE.Vector3) => v.clone().applyMatrix4(inv);
        const localDir = (v: THREE.Vector3) => v.clone().transformDirection(inv);
        const legs = emptyPose();
        bend(legs, lean, open, S.square, S.lean.neck * k, S.lean.head * k, height === null ? S.lean.drop * k : 0, S.lean.back, S.lean.spine * k * tier.curl, S.lean.chest * k * tier.curl);
        let sk = fk(legs);
        const foot = (f: [number, number]) => root.clone().addScaledVector(dir, -(f[0] - S.root.back)).addScaledVector(left, f[1] - side).setY(floor + ANKLE);
        const placed = (leg: "L" | "R", heel: number, ahead: number) => {
          const hip = jointPoint(sk, `thigh.${leg}`, [0, 0, 0]).applyMatrix4(world);
          const v = hip.y - (floor + ANKLE + heel);
          const reach = (LEG_UPPER + LEG_LOWER) * S.legReach;
          if (v >= reach) return null;
          const h = Math.sqrt(reach * reach - v * v);
          return hip.clone().addScaledVector(dir, ahead * h).setY(floor + ANKLE + heel);
        };
        let fr: number;
        let fl: number;
        if (height === null) {
          fr = solveLeg(legs, sk, "R", { ankle: local(foot([tier.back, S.feet.R[1]])), knee: localDir(dir.clone().addScaledVector(left, -0.2)), footYaw: S.feet.yawR });
          fl = solveLeg(legs, sk, "L", { ankle: local(foot([S.feet.L[0], S.feet.L[1]])), knee: localDir(dir.clone().addScaledVector(left, 0.3)), footYaw: S.feet.yawL });
        } else {
          const back = placed("R", tier.heel, -S.stretch.back);
          const front = placed("L", 0, S.stretch.front);
          if (!back || !front) continue;
          fr = solveLeg(legs, sk, "R", { ankle: local(back.addScaledVector(left, -S.stretch.side)), knee: localDir(dir.clone().addScaledVector(left, -0.2)), footYaw: S.feet.yawR, toe });
          fl = solveLeg(legs, sk, "L", { ankle: local(front.addScaledVector(left, S.stretch.side)), knee: localDir(dir.clone().addScaledVector(left, 0.3)), footYaw: S.feet.yawL });
        }
        if (fl > 0.02 || fr > 0.02) continue;
        for (const opt of options(tier.bridges))
          for (const grip of S.grips) {
            const { len: bridgeLen, along, tip, elevation, onRail } = opt;
            const pose = copy(legs);
            sk = fk(pose);
            const rest = ball.clone().addScaledVector(along, -(TABLE.ball + S.tipGap));
            const bridge = rest.clone().addScaledVector(along, -bridgeLen).addScaledVector(left, S.palmLeft);
            bridge.y = onRail ? TABLE.railTop + S.palmUp : (surfaceAt(bridge.x, bridge.z) ?? TABLE.railTop) + S.palmUp;
            const el = solveArm(pose, sk, "L", { target: local(bridge), elbow: localDir(left.clone().addScaledVector(up, -0.3)), wrist: [...S.wristL] });
            if (el > 0.005) continue;
            const g = tip.clone().addScaledVector(along, -grip);
            g.y -= S.gripDrop;
            const er = solveArm(pose, sk, "R", { target: local(g), elbow: localDir(elbowR), wrist: [...S.wristR] });
            if (er > 0.005) continue;
            const probe = copy(pose);
            const gb = tipOf(ball, along, -1).addScaledVector(along, -grip);
            gb.y -= S.gripDrop;
            const eb = solveArm(probe, fk(probe), "R", { target: local(gb), elbow: localDir(elbowR), wrist: [...S.wristR] });
            if (eb > 0.003) continue;
            if (bodyClearance(fk(probe), world) < S.margin) continue;
            const ahead = copy(pose);
            const gf = tipOf(ball, along, 1).addScaledVector(along, -grip);
            gf.y -= S.gripDrop;
            solveArm(ahead, fk(ahead), "R", { target: local(gf), elbow: localDir(elbowR), wrist: [...S.wristR] });
            if (bodyClearance(fk(ahead), world) < S.margin) continue;
            sk = fk(pose);
            if (bodyClearance(sk, world) < S.margin) continue;
            const chin = jointPoint(sk, "head", [0, 0, 0.05]).applyMatrix4(world);
            const lift = chin.y - tip.y;
            if (lift < S.chin[0]) continue;
            const score = (onRail ? S.railBridge.cost : Math.abs(bridgeLen - S.bridgeIdeal) * 4) + Math.abs(lift - S.chin[1]) * 2 + Math.abs(grip - S.gripIdeal) + Math.abs(extra) * 0.5;
            if (!best || score < best.score) best = { mode: "bridge", base: copy(pose), root, yaw, ball: ball.clone(), dir, along, elevation, grip, bridge, rest: null, score };
          }
      }
    if (best) return best;
  }
  return restStance(ball, dir, left, floor, out);
}

function restStance(ball: THREE.Vector3, dir: THREE.Vector3, left: THREE.Vector3, floor: number, out: number): Stance {
  const R = REST;
  const yaw = Math.atan2(dir.x, dir.z) + R.open;
  const tip0 = ball.clone().addScaledVector(dir, -(TABLE.ball + STANCE.tipGap));
  const head = ball.clone().addScaledVector(dir, -R.headBack).setY(ball.y - TABLE.ball);
  const handle = ball.clone().addScaledVector(dir, -(out - TABLE.rail * 0.5)).addScaledVector(left, R.handleSide).setY(TABLE.railTop + R.handleUp);
  let made: Stance | null = null;
  for (let back = R.back; back <= R.backMax + 1e-9 && !made; back += R.backStep)
    for (const side of R.sides) {
      const root = ball.clone().addScaledVector(dir, -(out + back)).addScaledVector(left, side).setY(floor);
      const gripAt = root.clone().addScaledVector(dir, R.ahead).addScaledVector(left, -R.gripSide).setY(floor + R.gripHeight);
      const along = tip0.clone().sub(gripAt).normalize();
      const elevation = THREE.MathUtils.radToDeg(Math.asin(-along.y));
      const pose = emptyPose();
      bend(pose, R.lean, R.open, STANCE.square, R.neck, R.head, R.drop, 0, 0.05, 0.03);
      const { world, inv } = frame(root, yaw);
      const local = (v: THREE.Vector3) => v.clone().applyMatrix4(inv);
      const localDir = (v: THREE.Vector3) => v.clone().transformDirection(inv);
      let sk = fk(pose);
      const feet = (f: [number, number]) => root.clone().addScaledVector(dir, -f[0]).addScaledVector(left, f[1]).setY(floor + ANKLE);
      solveLeg(pose, sk, "L", { ankle: local(feet(R.feet.L)), knee: localDir(dir.clone()) });
      solveLeg(pose, sk, "R", { ankle: local(feet(R.feet.R)), knee: localDir(dir.clone()) });
      sk = fk(pose);
      const el = solveArm(pose, sk, "L", { target: local(handle), elbow: localDir(left.clone().addScaledVector(up, -0.5)), wrist: [0, 0, 0] });
      sk = fk(pose);
      if (el > 0.01 || bodyClearance(sk, world) < STANCE.margin) continue;
      const grip = tip0.distanceTo(gripAt);
      made = { mode: "rest", base: copy(pose), root, yaw, ball: ball.clone(), dir, along, elevation, grip, bridge: head.clone(), rest: { head, handle }, score: 99 };
      break;
    }
  if (made) return made;
  const root = ball.clone().addScaledVector(dir, -(out + R.backMax)).setY(floor);
  const gripAt = root.clone().addScaledVector(dir, R.ahead).addScaledVector(left, -R.gripSide).setY(floor + R.gripHeight);
  const along = tip0.clone().sub(gripAt).normalize();
  const pose = emptyPose();
  bend(pose, R.lean, R.open, STANCE.square, R.neck, R.head, R.drop, 0, 0.05, 0.03);
  return { mode: "rest", base: pose, root, yaw, ball: ball.clone(), dir, along, elevation: THREE.MathUtils.radToDeg(Math.asin(-along.y)), grip: tip0.distanceTo(gripAt), bridge: head.clone(), rest: { head, handle }, score: 999 };
}

export function strokePose(st: Stance, stroke: number): Posed {
  const pose = copy(st.base);
  const { inv } = frame(st.root, st.yaw);
  const local = (v: THREE.Vector3) => v.clone().applyMatrix4(inv);
  const localDir = (v: THREE.Vector3) => v.clone().transformDirection(inv);
  const left = new THREE.Vector3().crossVectors(up, st.dir).normalize();
  const tip = tipOf(st.ball, st.along, stroke);
  const g = tip.clone().addScaledVector(st.along, -st.grip);
  if (st.mode === "bridge") g.y -= STANCE.gripDrop;
  let sk = fk(pose);
  const elbow =
    st.mode === "rest" ? st.dir.clone().multiplyScalar(-0.3).addScaledVector(left, -1).addScaledVector(up, 0.2) : st.dir.clone().multiplyScalar(-0.4).addScaledVector(up, 1).addScaledVector(left, -0.3);
  const reach = solveArm(pose, sk, "R", { target: local(g), elbow: localDir(elbow), wrist: [...STANCE.wristR] });
  sk = fk(pose);
  aimHead(pose, sk, local(st.ball.clone().addScaledVector(st.dir, 0.8)), STANCE.look);
  return { pose, root: st.root, yaw: st.yaw, tip, dir: st.along, reach };
}

export function addressPose(ball: THREE.Vector3, dir2: THREE.Vector2, stroke: number): Posed & { stance: Stance } {
  const stance = stanceFor(ball, dir2);
  return { ...strokePose(stance, stroke), stance };
}

export { palmPoint };
