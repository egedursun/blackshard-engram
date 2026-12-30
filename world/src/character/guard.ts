import * as THREE from "three";
import { REST } from "./wear-rules";
import { geoBox } from "../scene/geometry";

type Part = { joint: THREE.Object3D; m: THREE.Matrix4; half: THREE.Vector3; name: string };

type Wall = { joint: THREE.Object3D; boxes: THREE.Box3[]; center: THREE.Vector3; hits: (p: Part) => boolean };

type Arm = { upper: THREE.Object3D; fore: THREE.Object3D; hand: THREE.Object3D; parts: Part[] };

type Keep = { joint: THREE.Object3D; boxes: THREE.Box3[]; center: THREE.Vector3 };

type Lift = { hang: THREE.Object3D; space: THREE.Object3D; drape: THREE.Box3; meshes: THREE.Mesh[]; pack: Part[] };

export type Guard = { walls: Wall[]; keep: Keep[]; arms: Arm[]; lift: Lift | null };

const HEAD_WEAR = /^body\.(hat|headphones)(\.band)?$/;
const CHEST_WEAR = /^body\.(backpack|scarf)$/;
const SOFT = /^body\.(hair|beard|stubble)/;

function partOf(joint: THREE.Object3D, mesh: THREE.Mesh, through: THREE.Matrix4): Part {
  if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
  const bb = geoBox(mesh.geometry);
  const c = bb.getCenter(new THREE.Vector3());
  const half = bb.getSize(new THREE.Vector3()).multiplyScalar(0.5);
  return { joint, m: through.clone().multiply(new THREE.Matrix4().makeTranslation(c.x, c.y, c.z)), half, name: mesh.name };
}

function partsOn(joint: THREE.Object3D, joints: Set<THREE.Object3D>, pick: (m: THREE.Mesh) => boolean): Part[] {
  const out: Part[] = [];
  const walk = (o: THREE.Object3D, through: THREE.Matrix4) => {
    for (const c of o.children) {
      if (joints.has(c)) continue;
      c.updateMatrix();
      const m = through.clone().multiply(c.matrix);
      if ((c as THREE.Mesh).isMesh && pick(c as THREE.Mesh)) out.push(partOf(joint, c as THREE.Mesh, m));
      walk(c, m);
    }
  };
  walk(joint, new THREE.Matrix4());
  return out;
}

const boxOf = (p: Part) => new THREE.Box3(p.half.clone().negate(), p.half.clone()).applyMatrix4(p.m);

const solid = (p: Part) => Math.min(p.half.x, p.half.y, p.half.z) > REST.thin;

function middle(joint: THREE.Object3D, name: string): THREE.Vector3 {
  const m = joint.children.find((c) => c.name === name);
  return m ? m.position.clone() : new THREE.Vector3();
}

export function guardOf(joints: Record<string, THREE.Group>, hang: THREE.Object3D): Guard | null {
  const all = new Set<THREE.Object3D>(Object.values(joints));
  const { head, chest } = joints;
  const walls: Wall[] = [];
  const hats = partsOn(head, all, (m) => HEAD_WEAR.test(m.name)).map(boxOf);
  if (hats.length) walls.push({ joint: head, boxes: hats, center: middle(head, "body.head"), hits: () => true });
  const gear = partsOn(chest, all, (m) => CHEST_WEAR.test(m.name)).filter(solid).map(boxOf);
  if (gear.length) walls.push({ joint: chest, boxes: gear, center: middle(chest, "body.chest"), hits: () => true });
  const watch = partsOn(joints["forearm.L"], all, (m) => m.name === "body.watch").length > 0;
  const shell = head.children.find((c) => c.name === "body.hair") as THREE.Mesh | undefined;
  if (watch && shell?.visible) {
    const slabs = (shell.userData.boxes as number[][] | undefined) ?? [];
    walls.push({ joint: head, boxes: slabs.map((b) => new THREE.Box3(new THREE.Vector3(b[0], b[1], b[2]), new THREE.Vector3(b[3], b[4], b[5])).applyMatrix4(shell.matrix)), center: middle(head, "body.head"), hits: (p) => p.name === "body.watch" });
  }
  const drapes: THREE.Mesh[] = [];
  hang.traverse((c) => {
    if ((c as THREE.Mesh).isMesh && c.name === "body.hair.drape") drapes.push(c as THREE.Mesh);
  });
  const space = drapes[0]?.parent ?? hang;
  const pack = partsOn(chest, all, (m) => m.name === "body.backpack").filter(solid);
  let lift: Lift | null = null;
  if (drapes.length && pack.length && drapes.every((d) => d.parent === space)) {
    const drape = new THREE.Box3();
    for (const d of drapes) {
      if (!d.geometry.boundingBox) d.geometry.computeBoundingBox();
      d.scale.z = REST.lift.flat;
      d.updateMatrix();
      drape.union(geoBox(d.geometry).clone().applyMatrix4(d.matrix));
    }
    lift = { hang, space, drape: drape.expandByScalar(REST.margin), meshes: drapes, pack };
  }
  if (!walls.length && !lift) return null;
  const arms = (["L", "R"] as const).map((s) => ({
    upper: joints[`upperArm.${s}`],
    fore: joints[`forearm.${s}`],
    hand: joints[`hand.${s}`],
    parts: [...partsOn(joints[`upperArm.${s}`], all, () => true), ...partsOn(joints[`forearm.${s}`], all, () => true), ...partsOn(joints[`hand.${s}`], all, () => true)],
  }));
  const keep = [head, joints.neck, chest, joints.spine, joints.hips].map((joint) => {
    const boxes = partsOn(joint, all, (m) => !SOFT.test(m.name) && !HEAD_WEAR.test(m.name) && !CHEST_WEAR.test(m.name)).filter(solid).map(boxOf);
    return { joint, boxes, center: boxes.reduce((u, b) => u.union(b), new THREE.Box3()).getCenter(new THREE.Vector3()) };
  });
  return { walls, keep, arms, lift };
}

const into = new THREE.Matrix4();
const m4 = new THREE.Matrix4();
const ax = new THREE.Vector3();
const ay = new THREE.Vector3();
const az = new THREE.Vector3();
const c = new THREE.Vector3();
const t1 = new THREE.Vector3();
const t2 = new THREE.Vector3();
const t3 = new THREE.Vector3();
const turn = new THREE.Quaternion();
const up = new THREE.Quaternion();

function framed(part: Part, space: THREE.Matrix4): void {
  m4.multiplyMatrices(space, part.joint.matrixWorld).multiply(part.m);
  m4.extractBasis(ax, ay, az);
  c.setFromMatrixPosition(m4);
}

function reach(h: THREE.Vector3, i: 0 | 1 | 2): number {
  return Math.abs(ax.getComponent(i)) * h.x + Math.abs(ay.getComponent(i)) * h.y + Math.abs(az.getComponent(i)) * h.z;
}

function overlaps(part: Part, box: THREE.Box3): boolean {
  return depth(part, box) > 0;
}

const UNIT = [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1)];
const axis = new THREE.Vector3();

function depth(part: Part, box: THREE.Box3): number {
  const mid = box.getCenter(t1);
  const ext = box.getSize(t2).multiplyScalar(0.5);
  const gap = t3.subVectors(mid, c);
  const mine = [ax, ay, az];
  const h = [part.half.x, part.half.y, part.half.z];
  let least = Infinity;
  const test = (u: THREE.Vector3) => {
    const r = Math.abs(u.x) * ext.x + Math.abs(u.y) * ext.y + Math.abs(u.z) * ext.z + Math.abs(u.dot(ax)) * h[0] + Math.abs(u.dot(ay)) * h[1] + Math.abs(u.dot(az)) * h[2];
    least = Math.min(least, r - Math.abs(gap.dot(u)));
  };
  for (const u of UNIT) test(u);
  for (const u of mine) test(u);
  for (const u of UNIT)
    for (const v of mine) {
      axis.crossVectors(u, v);
      const l = axis.length();
      if (l > 1e-6) test(axis.divideScalar(l));
    }
  return Math.max(0, least);
}

const own = new THREE.Box3();
const other = new THREE.Matrix4();

function apart(g: Guard, arm: Arm): number[] {
  const out: number[] = [];
  for (const them of g.arms) {
    if (them === arm) continue;
    for (const q of them.parts) {
      other.multiplyMatrices(q.joint.matrixWorld, q.m).invert();
      own.min.copy(q.half).negate();
      own.max.copy(q.half);
      for (const part of arm.parts) {
        framed(part, other);
        out.push(depth(part, own));
      }
    }
  }
  return out;
}

function exit(part: Part, box: THREE.Box3, n: THREE.Vector3): number {
  let t = Infinity;
  for (const i of [0, 1, 2] as const) {
    const r = reach(part.half, i);
    const v = n.getComponent(i);
    if (v > REST.tiny) t = Math.min(t, (box.max.getComponent(i) - (c.getComponent(i) - r)) / v);
    else if (v < -REST.tiny) t = Math.min(t, (c.getComponent(i) + r - box.min.getComponent(i)) / -v);
  }
  return t;
}

function rotate(o: THREE.Object3D, from: THREE.Vector3, to: THREE.Vector3): void {
  if (from.lengthSq() < 1e-12 || to.lengthSq() < 1e-12) return;
  turn.setFromUnitVectors(from.normalize(), to.normalize());
  o.parent!.getWorldQuaternion(up);
  o.quaternion.premultiply(up.clone().invert().multiply(turn).multiply(up));
  o.updateMatrixWorld(true);
}

function move(arm: Arm, push: THREE.Vector3): void {
  const S = new THREE.Vector3().setFromMatrixPosition(arm.upper.matrixWorld);
  const E = new THREE.Vector3().setFromMatrixPosition(arm.fore.matrixWorld);
  const W = new THREE.Vector3().setFromMatrixPosition(arm.hand.matrixWorld);
  const T = W.clone().add(push);
  const a = E.distanceTo(S);
  const b = W.distanceTo(E);
  const to = T.clone().sub(S);
  const d = THREE.MathUtils.clamp(to.length(), Math.abs(a - b) + REST.tiny, a + b - REST.tiny);
  const dir = to.normalize();
  const bend = E.clone().sub(S);
  const pole = bend.clone().addScaledVector(dir, -bend.dot(dir));
  if (pole.lengthSq() < 1e-10) return;
  pole.normalize();
  const cos = THREE.MathUtils.clamp((a * a + d * d - b * b) / (2 * a * d), -1, 1);
  const E2 = S.clone().addScaledVector(dir, a * cos).addScaledVector(pole, a * Math.sqrt(1 - cos * cos));
  rotate(arm.upper, bend, E2.clone().sub(S));
  const E1 = new THREE.Vector3().setFromMatrixPosition(arm.fore.matrixWorld);
  const W1 = new THREE.Vector3().setFromMatrixPosition(arm.hand.matrixWorld);
  rotate(arm.fore, W1.sub(E1), T.sub(E1));
}

function pivot(o: THREE.Object3D, at: THREE.Vector3, push: THREE.Vector3): void {
  const S = new THREE.Vector3().setFromMatrixPosition(o.matrixWorld);
  rotate(o, at.clone().sub(S), at.clone().add(push).sub(S));
}

type Mode = (arm: Arm, at: THREE.Vector3, push: THREE.Vector3) => void;

const MODES: Mode[] = [(arm, at, push) => pivot(arm.fore, at, push), (arm, _at, push) => move(arm, push), (arm, at, push) => pivot(arm.upper, at, push)];

const AXES = [new THREE.Vector3(1, 0, 0), new THREE.Vector3(-1, 0, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, -1, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 0, -1)];

type Hit = { part: Part; box: THREE.Box3; joint: THREE.Object3D; center: THREE.Vector3 };

type Pair = { keep: number; wall: number; inner: Hit | null; outer: Hit | null };

function pairs(g: Guard, arm: Arm): Pair[] {
  const out: Pair[] = [];
  for (const joint of [arm.upper, arm.fore, arm.hand]) {
    const mine = arm.parts.filter((p) => p.joint === joint);
    for (const set of g.keep) {
      if (joint.parent === set.joint || set.joint.parent === joint) continue;
      into.copy(set.joint.matrixWorld).invert();
      const pair: Pair = { keep: 0, wall: 0, inner: null, outer: null };
      for (const part of mine) {
        framed(part, into);
        for (const box of set.boxes) {
          const d = depth(part, box);
          if (d > pair.keep) [pair.keep, pair.inner] = [d, { part, box, joint: set.joint, center: set.center }];
        }
        for (const wall of g.walls) {
          if (wall.joint !== set.joint || !wall.hits(part)) continue;
          for (const box of wall.boxes) {
            const d = depth(part, box);
            if (d > pair.wall) [pair.wall, pair.outer] = [d, { part, box, joint: wall.joint, center: wall.center }];
          }
        }
      }
      out.push(pair);
    }
  }
  return out;
}

const score = (now: Pair[], today: number[]) => Math.max(0, ...now.map((p, i) => Math.max(p.keep, p.wall) - today[i]));

function rest(g: Guard): void {
  const n = new THREE.Vector3();
  for (const arm of g.arms) {
    const today = pairs(g, arm).map((p) => p.keep);
    const touch = apart(g, arm);
    for (let k = 0; k < REST.tries; k++) {
      const now = pairs(g, arm);
      const worst = score(now, today);
      if (worst <= REST.margin) break;
      const i = now.findIndex((p, j) => Math.max(p.keep, p.wall) - today[j] === worst);
      const hit = now[i].wall >= now[i].keep ? now[i].outer : now[i].inner;
      if (!hit) break;
      const { part, box } = hit;
      const wall = hit;
      into.copy(wall.joint.matrixWorld).invert();
      framed(part, into);
      const from = c.clone();
      const ways = [...AXES, n.subVectors(from, wall.center).lengthSq() > 1e-10 ? n.clone().normalize() : AXES[2]]
        .map((v) => ({ v, t: Math.max(0, exit(part, box, v) - today[i]) }))
        .filter((w) => Number.isFinite(w.t))
        .sort((a, b) => a.t - b.t);
      const upper = arm.upper.quaternion.clone();
      const fore = arm.fore.quaternion.clone();
      const at = from.clone().applyMatrix4(wall.joint.matrixWorld);
      let moved = false;
      search: for (const share of REST.shares)
        for (const w of ways)
          for (const [m, mode] of MODES.entries()) {
            if (m === 0 && part.joint === arm.upper) continue;
            const push = from.clone().addScaledVector(w.v, w.t * share + REST.margin).applyMatrix4(wall.joint.matrixWorld).sub(at);
            mode(arm, at, push);
            if (score(pairs(g, arm), today) < worst - REST.margin && apart(g, arm).every((d, j) => d <= touch[j] + REST.give)) {
              moved = true;
              break search;
            }
            arm.upper.quaternion.copy(upper);
            arm.fore.quaternion.copy(fore);
            arm.upper.updateMatrixWorld(true);
          }
      if (!moved) break;
    }
  }
}

const folded = new THREE.Box3();

function clear(l: Lift, space: THREE.Matrix4, fold: number): boolean {
  folded.copy(l.drape);
  folded.min.y *= fold;
  folded.max.y *= fold;
  for (const part of l.pack) {
    framed(part, space);
    if (overlaps(part, folded)) return false;
  }
  return true;
}

function search(ok: (v: number) => boolean, from: number, to: number, step: number): number | null {
  if (ok(from)) return from;
  let lo = from;
  let hi = from + step;
  while (Math.sign(step) * (to - hi) >= 0 && !ok(hi)) [lo, hi] = [hi, hi + step];
  if (Math.sign(step) * (to - hi) < 0) return null;
  for (let i = 0; i < REST.lift.refine; i++) {
    const mid = (lo + hi) / 2;
    if (ok(mid)) hi = mid;
    else lo = mid;
  }
  return hi;
}

function lifted(l: Lift): void {
  const base = l.hang.rotation.x;
  let fold = 1;
  const at = (a: number) => {
    l.hang.rotation.x = base + a;
    l.hang.updateMatrixWorld(true);
    return clear(l, into.copy(l.space.matrixWorld).invert(), fold);
  };
  const a = search(at, 0, REST.lift.cap, REST.lift.step);
  if (a !== null) {
    at(a);
    return;
  }
  at(REST.lift.cap);
  const f = search((v) => ((fold = v), at(REST.lift.cap)), 1, REST.lift.least, -REST.lift.fold) ?? REST.lift.least;
  fold = f;
  at(REST.lift.cap);
  for (const m of l.meshes) m.scale.y = fold;
  l.hang.updateMatrixWorld(true);
}

export function settle(g: Guard, root: THREE.Object3D): void {
  if (g.lift) for (const m of g.lift.meshes) m.scale.y = 1;
  root.updateMatrixWorld(true);
  if (g.lift) lifted(g.lift);
  if (g.walls.length) rest(g);
}
