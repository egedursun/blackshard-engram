import * as THREE from "three";
import type { Pose } from "../character/pose";
import { ARM_BULK, BELLY, DIM, ORDER, type JointName } from "../character/rig";
import {
  armBulk,
  bellyOf,
  proportionsFor,
  type Ahead,
  type BodyType,
  type Build,
  type Outward,
  type Proportions,
} from "../character/outfit";
import { ARM_LOWER, ARM_UPPER, PALM, fk, solveArm, type Side, type Skeleton } from "./ik";

export const FIT = {
  reach: 0.05,
  touch: 0.004,
  still: 0.0005,
  cap: 0.08,
  lever: 0.08,
  least: 0.3,
  pair: 0.14,
  over: 0.01,
  face: 0.16,
  rounds: 3,
  mouth: [0, 0.07, 0.12] as [number, number, number],
  hold: { allow: 0.004, turn: 0.9, steps: 12, refine: 5, lean: 0.004, short: 0.004, slide: 0.03, tries: 4, cost: 0.15 },
  leg: { rounds: 2, turn: 0.4, steps: 8, refine: 4, lean: 0.004, slack: 0.004 },
};

type V = [number, number, number];

type Shape = { bone: JointName; c: V; h: V };

type Pair = { bone: JointName; was: Shape; now: Shape };

type Part = Pair & { name: string; upper: boolean; against: Pair[]; mates: Pair[] };

type LegPart = Pair & { name: string; against: Pair[] };

export type Fit = { body: BodyType; build: Build; parts: Record<Side, Part[]>; legs: Record<Side, LegPart[]> };

const SIDES = ["L", "R"] as const;

function bellyShape(body: BodyType, build: Build, flat: boolean): Shape {
  const b = bellyOf(body, build, flat);
  if (!b) return { bone: "spine", c: [0, 0, 0], h: [0, 0, 0] };
  const [, lo, hi] = BELLY.tiers[0];
  const y0 = b.y - b.h / 2 + b.h * lo;
  const y1 = b.y - b.h / 2 + b.h * hi;
  return { bone: "spine", c: [0, (y0 + y1) / 2, (b.front + b.rear) / 2], h: [b.w / 2, (y1 - y0) / 2, Math.max(0, b.front - b.rear) / 2] };
}

function torso(P: Proportions): Record<string, Shape> {
  const az = (part: Ahead) => P.ahead?.[part] ?? 0;
  const out = (part: Outward) => P.out?.[part] ?? 0;
  const J = P.jacket;
  const all: Record<string, Shape> = {
    chest: {
      bone: "chest",
      c: [0, P.chest.y, az("chest")],
      h: [P.chest.w / 2, P.chest.h / 2, P.chest.d / 2],
    },
    waist: {
      bone: "spine",
      c: [0, P.waist.y, az("waist")],
      h: [P.waist.w / 2, P.waist.h / 2, P.waist.d / 2],
    },
    hips: {
      bone: "hips",
      c: [0, P.hips.y, az("hips")],
      h: [P.hips.w / 2, P.hips.h / 2, P.hips.d / 2],
    },
    head: {
      bone: "head",
      c: [0, P.head.y, P.head.z],
      h: [P.head.w / 2, P.head.h / 2, P.head.d / 2],
    },
    neck: {
      bone: "neck",
      c: [0, P.neck.y, 0],
      h: [P.neck.w / 2, P.neck.h / 2, P.neck.w / 2],
    },
    hem: {
      bone: "hips",
      c: [0, J.hemY, az("hips")],
      h: [(P.hips.w + J.flare) / 2, J.hem / 2, (P.hips.d + J.flare) / 2],
    },
  };
  for (const side of SIDES) {
    const sx = side === "L" ? 1 : -1;
    all[`thigh.${side}`] = {
      bone: `thigh.${side}`,
      c: [sx * out("thigh"), -DIM.thigh / 2 + 0.01, az("thigh")],
      h: [P.thigh.w / 2, (DIM.thigh - 0.02) / 2, P.thigh.d / 2],
    };
    all[`knee.${side}`] = {
      bone: `shin.${side}`,
      c: [sx * out("knee"), 0, 0.004 + az("knee")],
      h: [P.knee.s / 2, P.knee.s * 0.4, P.knee.s / 2],
    };
    all[`shin.${side}`] = {
      bone: `shin.${side}`,
      c: [sx * out("shin"), -P.shin.len / 2 - 0.035, az("shin")],
      h: [P.shin.w / 2, P.shin.len / 2, P.shin.d / 2],
    };
    all[`shoe.${side}`] = {
      bone: `foot.${side}`,
      c: [0, P.shoe.y, P.shoe.z],
      h: [P.shoe.w / 2, P.shoe.h / 2, P.shoe.d / 2],
    };
  }
  return all;
}

function arm(P: Proportions, side: Side, bulk: { w: number; d: number } | null = null): Record<string, Shape> {
  const sx = side === "L" ? 1 : -1;
  const az = (part: Ahead) => P.ahead?.[part] ?? 0;
  const out = (part: Outward) => sx * (P.out?.[part] ?? 0);
  const fat: Shape = bulk
    ? { bone: `upperArm.${side}`, c: [out("upperArm") + (sx * (bulk.w - P.upperArm.w)) / 2, -DIM.upperArm * ARM_BULK.at, az("upperArm")], h: [bulk.w / 2, (DIM.upperArm * ARM_BULK.len) / 2, bulk.d / 2] }
    : { bone: `upperArm.${side}`, c: [out("upperArm"), -DIM.upperArm * ARM_BULK.at, az("upperArm")], h: [P.upperArm.w / 2, (DIM.upperArm * ARM_BULK.len) / 2, P.upperArm.d / 2] };
  return {
    bulk: fat,
    shoulder: {
      bone: `upperArm.${side}`,
      c: [out("shoulder"), -0.02, 0],
      h: [P.shoulder.s / 2, P.shoulder.s / 2, P.shoulder.s / 2],
    },
    upperArm: {
      bone: `upperArm.${side}`,
      c: [out("upperArm"), -DIM.upperArm / 2, az("upperArm")],
      h: [P.upperArm.w / 2, (DIM.upperArm - 0.03) / 2, P.upperArm.d / 2],
    },
    elbow: {
      bone: `forearm.${side}`,
      c: [out("elbow"), 0, 0],
      h: [P.elbow.s / 2, P.elbow.s / 2, P.elbow.s / 2],
    },
    forearm: {
      bone: `forearm.${side}`,
      c: [out("forearm"), -P.forearm.len / 2 - 0.01, az("forearm")],
      h: [P.forearm.w / 2, (P.forearm.len - 0.04) / 2, P.forearm.d / 2],
    },
    cuff: {
      bone: `forearm.${side}`,
      c: [out("forearm"), -P.cuff.y, az("forearm")],
      h: [(P.forearm.w + 0.01) / 2, P.cuff.h / 2, (P.forearm.d + 0.01) / 2],
    },
    hand: {
      bone: `hand.${side}`,
      c: [0, -P.hand.y, 0.004],
      h: [P.hand.w / 2, P.hand.h / 2, P.hand.d / 2],
    },
    thumb: {
      bone: `hand.${side}`,
      c: [-sx * 0.034, -0.035, 0.024],
      h: [0.014, 0.0225, 0.015],
    },
  };
}

const AGAINST: Record<string, string[]> = {
  shoulder: ["head", "neck"],
  bulk: ["head", "neck", "chest", "waist", "belly", "hips", "hem", "thigh.L", "thigh.R"],
  upperArm: ["head", "neck", "waist", "belly", "hips", "hem", "thigh.L", "thigh.R"],
  elbow: ["head", "neck", "chest", "waist", "belly", "hips", "hem", "thigh.L", "thigh.R", "knee.L", "knee.R"],
  forearm: ["head", "neck", "chest", "waist", "belly", "hips", "hem", "thigh.L", "thigh.R", "knee.L", "knee.R"],
  cuff: ["head", "neck", "chest", "waist", "belly", "hips", "hem", "thigh.L", "thigh.R", "knee.L", "knee.R", "shin.L", "shin.R"],
  hand: ["head", "neck", "chest", "waist", "belly", "hips", "hem", "thigh.L", "thigh.R", "knee.L", "knee.R", "shin.L", "shin.R"],
  thumb: ["head", "neck", "chest", "waist", "belly", "hips", "hem", "thigh.L", "thigh.R", "knee.L", "knee.R", "shin.L", "shin.R"],
};

const UPPER = new Set(["shoulder", "upperArm", "bulk", "elbow"]);

const LEG_AGAINST: Record<string, string[]> = {
  thigh: ["waist", "chest", "thigh", "knee", "shin", "shoe"],
  knee: ["waist", "chest", "hem", "thigh", "knee", "shin", "shoe"],
  shin: ["waist", "chest", "hem", "thigh", "knee", "shin", "shoe"],
};

const OTHER: Record<Side, Side> = { L: "R", R: "L" };

const MATES = new Set(["hand", "thumb"]);

const OLD = new Set(["upperArm", "bulk", "elbow", "forearm", "cuff", "hand", "thumb"]);

const fits = new Map<string, Fit | null>();

// How much deeper a body's thighs are than its medium body's, metres, never below zero: a large build's thighs deepen
// at the back (BUILD_AHEAD), which is what a pose made on the medium body has to make room for where a thigh's back
// meets a foot, a shin, the other thigh or the ground.
export function thighDeep(body: BodyType = "male", build: Build = "medium"): number {
  return Math.max(0, proportionsFor(body, build).thigh.d - proportionsFor(body, "medium").thigh.d);
}

export function fitFor(body: BodyType, build: Build = "medium"): Fit | null {
  const key = `${body}:${build}`;
  if (fits.has(key)) return fits.get(key)!;
  if (build === "medium") {
    fits.set(key, null);
    return null;
  }
  const M = proportionsFor(body, "medium");
  const B = proportionsFor(body, build);
  const was = torso(M);
  const now = torso(B);
  was.belly = bellyShape(body, build, true);
  now.belly = bellyShape(body, build, false);
  const parts = {} as Record<Side, Part[]>;
  for (const side of SIDES) {
    const am = arm(M, side);
    const fat = armBulk(body, build);
    const ab = arm(B, side, fat);
    const om = arm(M, OTHER[side]);
    const ob = arm(B, OTHER[side], fat);
    parts[side] = Object.keys(am).map((n) => ({
      mates: MATES.has(n) ? [...MATES].map((t) => ({ bone: om[t].bone, was: om[t], now: ob[t] })) : [],
      name: n,
      bone: am[n].bone,
      was: am[n],
      now: ab[n],
      upper: UPPER.has(n),
      against: AGAINST[n].map((t) => ({
        bone: was[t].bone,
        was: was[t],
        now: now[t],
      })),
    }));
  }
  const legs = {} as Record<Side, LegPart[]>;
  for (const side of SIDES)
    legs[side] = Object.keys(LEG_AGAINST).map((n) => {
      const me = `${n}.${side}`;
      return {
        name: n,
        bone: was[me].bone,
        was: was[me],
        now: now[me],
        against: LEG_AGAINST[n].map((t) => {
          const key = t in was ? t : `${t}.${OTHER[side]}`;
          return { bone: was[key].bone, was: was[key], now: now[key] };
        }),
      };
    });
  const fit = { body, build, parts, legs };
  fits.set(key, fit);
  return fit;
}

type Box = { c: THREE.Vector3; a: THREE.Vector3[]; h: number[] };

function boxOf(sk: Skeleton, s: Shape): Box {
  const m = sk[s.bone];
  const a = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  m.extractBasis(a[0], a[1], a[2]);
  return {
    c: new THREE.Vector3(...s.c).applyMatrix4(m),
    a: a.map((v) => v.normalize()),
    h: [...s.h],
  };
}

function spread(b: Box, n: THREE.Vector3): number {
  return (
    b.h[0] * Math.abs(b.a[0].dot(n)) +
    b.h[1] * Math.abs(b.a[1].dot(n)) +
    b.h[2] * Math.abs(b.a[2].dot(n))
  );
}

function apart(arm: Box, body: Box): { sep: number; n: THREE.Vector3 } {
  const d = arm.c.clone().sub(body.c);
  const axes = [...arm.a, ...body.a];
  for (const u of arm.a)
    for (const v of body.a) {
      const c = u.clone().cross(v);
      if (c.lengthSq() > 1e-10) axes.push(c.normalize());
    }
  let sep = -Infinity;
  let n = axes[0];
  for (const axis of axes) {
    const along = d.dot(axis);
    const gap = Math.abs(along) - spread(arm, axis) - spread(body, axis);
    if (gap > sep) {
      sep = gap;
      n = along >= 0 ? axis : axis.clone().negate();
    }
  }
  return { sep, n };
}

function deepest(b: Box, n: THREE.Vector3): THREE.Vector3 {
  const p = b.c.clone();
  for (let i = 0; i < 3; i++)
    p.addScaledVector(b.a[i], -Math.sign(b.a[i].dot(n)) * b.h[i]);
  return p;
}

function fade(sep: number): number {
  return sep <= FIT.touch
    ? 1
    : sep >= FIT.reach
      ? 0
      : (FIT.reach - sep) / (FIT.reach - FIT.touch);
}

type Need = {
  part: Part;
  v: THREE.Vector3;
  at: THREE.Vector3;
  shrink: boolean;
};

function needs(
  sk: Skeleton,
  base: Skeleton,
  side: Side,
  fit: Fit,
  held: boolean,
): Need[] {
  const out: Need[] = [];
  for (const part of fit.parts[side]) {
    if (!OLD.has(part.name)) continue;
    const mine = boxOf(sk, part.now);
    const then = boxOf(base, part.was);
    let best: Need | null = null;
    for (const s of part.against) {
      if (s.bone === "head" || s.bone === "neck") continue;
      const was = apart(then, boxOf(base, s.was));
      const w =
        held && part.bone === `hand.${side}` && was.sep > FIT.touch
          ? 0
          : fade(was.sep);
      if (w <= 0) continue;
      const now = apart(mine, boxOf(sk, s.now));
      const want =
        part.name === "hand" && was.sep <= FIT.touch
          ? (was.sep - now.sep) * w
          : Math.max(0, Math.max(0, -now.sep) - Math.max(0, -was.sep) - FIT.hold.allow);
      if (Math.abs(want) <= FIT.still) continue;
      if (!best || Math.abs(want) > best.v.length())
        best = {
          part,
          v: now.n.clone().multiplyScalar(want),
          at: deepest(mine, now.n),
          shrink: want < 0,
        };
    }
    if (best) out.push(best);
  }
  return out;
}

function point(sk: Skeleton, name: JointName, y = 0): THREE.Vector3 {
  return new THREE.Vector3(0, y, 0).applyMatrix4(sk[name]);
}

function quatOf(pose: Pose, name: JointName): THREE.Quaternion {
  const r = pose.joints[name];
  return new THREE.Quaternion().setFromEuler(
    new THREE.Euler(r[0], r[1], r[2], ORDER[name] ?? "XYZ"),
  );
}

function setQuat(pose: Pose, name: JointName, quat: THREE.Quaternion): void {
  const e = new THREE.Euler().setFromQuaternion(quat, ORDER[name] ?? "XYZ");
  pose.joints[name] = [e.x, e.y, e.z];
}

function worldQuat(sk: Skeleton, name: JointName): THREE.Quaternion {
  return new THREE.Quaternion().setFromRotationMatrix(
    new THREE.Matrix4().extractRotation(sk[name]),
  );
}

function capped(v: THREE.Vector3): THREE.Vector3 {
  return v.length() > FIT.cap ? v.setLength(FIT.cap) : v;
}

function local(
  world: THREE.Quaternion,
  parent: THREE.Quaternion,
): THREE.Quaternion {
  return parent.clone().invert().multiply(world).multiply(parent);
}

function bigger(a: THREE.Vector3, b: THREE.Vector3): THREE.Vector3 {
  return b.length() > a.length() ? b : a;
}

function armExcess(sk: Skeleton, base: Skeleton, fit: Fit, side: Side): { sum: number; push: THREE.Vector3 } {
  let sum = 0;
  const push = new THREE.Vector3();
  for (const part of fit.parts[side]) {
    const mine = boxOf(sk, part.now);
    const then = boxOf(base, part.was);
    for (const s of [...part.against, ...part.mates]) {
      const was = apart(then, boxOf(base, s.was)).sep;
      if (was > FIT.reach) continue;
      const now = apart(mine, boxOf(sk, s.now));
      const e = Math.max(0, Math.max(0, -now.sep) - Math.max(0, -was) - FIT.hold.allow);
      if (!e) continue;
      sum += e;
      push.addScaledVector(now.n, e);
    }
  }
  return { sum, push };
}

function turned(pose: Pose, sk: Skeleton, side: Side, turn: number): Pose {
  const ua: JointName = `upperArm.${side}`;
  const S = point(sk, ua);
  const axis = point(sk, `hand.${side}`, -PALM).sub(S).normalize();
  const R = new THREE.Quaternion().setFromAxisAngle(axis, turn);
  const qu = quatOf(pose, ua);
  const qf = quatOf(pose, `forearm.${side}`);
  const qh = quatOf(pose, `hand.${side}`);
  const nu = local(R, worldQuat(sk, "chest")).multiply(qu);
  const out: Pose = { ...pose, joints: { ...pose.joints } };
  setQuat(out, ua, nu);
  setQuat(out, `hand.${side}`, qf.clone().invert().multiply(nu.clone().invert()).multiply(qu).multiply(qf).multiply(qh));
  return out;
}

function slid(pose: Pose, sk: Skeleton, side: Side, by: THREE.Vector3): Pose {
  const S = point(sk, `upperArm.${side}`);
  const E = point(sk, `forearm.${side}`);
  const W = point(sk, `hand.${side}`);
  const f = pose.joints[`forearm.${side}`];
  const solved = (shift: THREE.Vector3): Pose => {
    const out: Pose = { ...pose, joints: { ...pose.joints } };
    const target = W.clone().sub(E).setLength(ARM_LOWER).add(E).add(shift);
    solveArm(out, sk, side, { target, elbow: E.clone().sub(S), twist: f[1], wrist: [...pose.joints[`hand.${side}`]] });
    return out;
  };
  const a = solved(new THREE.Vector3());
  const b = solved(by);
  const out: Pose = { ...pose, joints: { ...pose.joints } };
  for (const j of [`upperArm.${side}`, `forearm.${side}`, `hand.${side}`] as JointName[])
    setQuat(out, j, quatOf(b, j).multiply(quatOf(a, j).invert()).multiply(quatOf(pose, j)));
  return out;
}

function bestTurn(pose: Pose, base: Skeleton, fit: Fit, side: Side): { pose: Pose; cost: number; turn: number } {
  const H = FIT.hold;
  const sk = fk(pose);
  const cost = (t: number) => armExcess(fk(turned(pose, sk, side, t)), base, fit, side).sum + H.lean * Math.abs(t);
  let best = 0;
  let low = cost(0);
  for (let i = -H.steps; i <= H.steps; i++) {
    if (!i) continue;
    const t = (H.turn * i) / H.steps;
    const c = cost(t);
    if (c < low - 1e-9) {
      low = c;
      best = t;
    }
  }
  let span = H.turn / H.steps;
  for (let k = 0; k < H.refine && best !== 0; k++) {
    span /= 2;
    for (const t of [best - span, best + span]) {
      const c = cost(t);
      if (c < low) {
        low = c;
        best = t;
      }
    }
  }
  return { pose: best ? turned(pose, sk, side, best) : pose, cost: low, turn: best };
}

export type Hold = { turn: number; slide: [number, number, number] };

export function holdSeed(pose: Pose, base: Skeleton, fit: Fit, side: Side, face: boolean): Hold | null {
  const H = FIT.hold;
  const sk = fk(pose);
  const start = armExcess(sk, base, fit, side);
  if (start.sum <= FIT.still) return null;
  let pick = bestTurn(pose, base, fit, side);
  let slide = new THREE.Vector3();
  let turn = pick.turn;
  const left = armExcess(fk(pick.pose), base, fit, side);
  if (!face && left.sum > H.short && left.push.lengthSq() > 1e-12) {
    const dir = left.push.clone().normalize();
    for (let i = 1; i <= H.tries; i++) {
      const s = (H.slide * i) / H.tries;
      const by = dir.clone().multiplyScalar(s);
      const got = bestTurn(slid(pose, sk, side, by), base, fit, side);
      const c = got.cost + H.cost * s;
      if (c < pick.cost) {
        pick = { pose: got.pose, cost: c, turn: got.turn };
        slide = by;
        turn = got.turn;
      }
    }
  }
  if (!turn && !slide.lengthSq()) return null;
  const l = slide.applyQuaternion(worldQuat(sk, "chest").invert());
  return { turn, slide: [l.x, l.y, l.z] };
}

export function holdFace(pose: Pose, side: Side): boolean {
  const sk = fk(pose);
  return point(sk, `hand.${side}`, -PALM).distanceTo(new THREE.Vector3(...FIT.mouth).applyMatrix4(sk.head)) < FIT.face;
}

function fitSide(
  pose: Pose,
  base: Skeleton,
  fit: Fit,
  side: Side,
  held: boolean,
  shared: THREE.Vector3 | null,
): boolean {
  const sk = fk(pose);
  const ua: JointName = `upperArm.${side}`;
  const fa: JointName = `forearm.${side}`;
  const S = point(sk, ua);
  const E = point(sk, fa);
  const P = point(sk, `hand.${side}`, -PALM);
  if (held) return false;
  const all = needs(sk, base, side, fit, held);
  if (shared)
    for (const n of all)
      if (n.part.name === "hand") n.v.copy(bigger(n.v, shared));
  let dE = new THREE.Vector3();
  for (const n of all)
    if (n.part.upper)
      dE = bigger(
        dE,
        n.v
          .clone()
          .divideScalar(
            Math.max(FIT.least, Math.min(1, n.at.distanceTo(S) / ARM_UPPER)),
          ),
      );
  const lower = all.filter((n) => !n.part.upper);
  if (dE.length() <= FIT.still && !lower.length) return false;
  const qc = worldQuat(sk, "chest");
  const qu = quatOf(pose, ua);
  const qf = quatOf(pose, fa);
  capped(dE);
  let R = new THREE.Quaternion().setFromUnitVectors(
    E.clone().sub(S).normalize(),
    E.clone().add(dE).sub(S).normalize(),
  );
  const carried = (x: THREE.Vector3) =>
    x.clone().sub(S).applyQuaternion(R).add(S).sub(x);
  let scale = 1;
  for (const n of lower) {
    if (!n.shrink) continue;
    const along = carried(n.at).dot(n.v.clone().normalize());
    if (along > n.v.length()) scale = Math.min(scale, n.v.length() / along);
  }
  if (scale < 1)
    R = new THREE.Quaternion().setFromUnitVectors(
      E.clone().sub(S).normalize(),
      E.clone().addScaledVector(dE, scale).sub(S).normalize(),
    );
  const E2 = E.clone().sub(S).applyQuaternion(R).add(S);
  let dP = new THREE.Vector3();
  for (const n of lower) {
    const len = n.v.length();
    const dir = n.v.clone().divideScalar(len);
    const left = len - carried(n.at).dot(dir);
    if (left <= FIT.still) continue;
    dP = bigger(
      dP,
      dir.multiplyScalar(
        (left * ARM_LOWER) / Math.max(FIT.lever, n.at.distanceTo(E)),
      ),
    );
  }
  capped(dP);
  const nu = local(R, qc).multiply(qu);
  setQuat(pose, ua, nu);
  const Pc = P.clone().sub(S).applyQuaternion(R).add(S);
  if (dP.length() <= FIT.still) {
    let own = new THREE.Vector3();
    for (const n of lower) if (n.part.name === "hand") own = bigger(own, n.v);
    const over = Pc.clone().sub(P).sub(own);
    if (over.length() <= FIT.over) return true;
    dP.copy(over.setLength(over.length() - FIT.over).negate());
  }
  const F = new THREE.Quaternion().setFromUnitVectors(
    Pc.clone().sub(E2).normalize(),
    Pc.clone().add(dP).sub(E2).normalize(),
  );
  setQuat(pose, fa, local(F, qc.clone().multiply(nu)).multiply(qf));
  return true;
}

function handNeed(
  sk: Skeleton,
  base: Skeleton,
  fit: Fit,
  side: Side,
  held: boolean,
): THREE.Vector3 {
  let best = new THREE.Vector3();
  for (const n of needs(sk, base, side, fit, held))
    if (n.part.name === "hand") best = bigger(best, n.v);
  return best;
}

function legExcess(sk: Skeleton, base: Skeleton, fit: Fit, side: Side): number {
  let sum = 0;
  for (const part of fit.legs[side]) {
    const mine = boxOf(sk, part.now);
    const then = boxOf(base, part.was);
    for (const s of part.against) {
      const was = apart(then, boxOf(base, s.was)).sep;
      if (was > FIT.reach) continue;
      sum += Math.max(0, Math.max(0, -apart(mine, boxOf(sk, s.now)).sep) - Math.max(0, -was) - FIT.hold.allow);
    }
  }
  return sum;
}

function swung(pose: Pose, sk: Skeleton, side: Side, turn: number): Pose {
  const th: JointName = `thigh.${side}`;
  const H = point(sk, th);
  const axis = point(sk, `foot.${side}`).sub(H).normalize();
  const R = new THREE.Quaternion().setFromAxisAngle(axis, turn);
  const qt = quatOf(pose, th);
  const qs = quatOf(pose, `shin.${side}`);
  const qf = quatOf(pose, `foot.${side}`);
  const nt = local(R, worldQuat(sk, "hips")).multiply(qt);
  const out: Pose = { ...pose, joints: { ...pose.joints } };
  setQuat(out, th, nt);
  setQuat(
    out,
    `foot.${side}`,
    qs
      .clone()
      .invert()
      .multiply(nt.clone().invert())
      .multiply(qt)
      .multiply(qs)
      .multiply(qf),
  );
  return out;
}

export function legSeed(pose: Pose, base: Skeleton, fit: Fit, side: Side): number {
  const sk = fk(pose);
  const L = FIT.leg;
  const now = Math.max(0, legExcess(sk, base, fit, side) - L.slack);
  if (now <= FIT.still) return 0;
  if (point(sk, `foot.${side}`).distanceTo(point(sk, `thigh.${side}`)) < 1e-4) return 0;
  const cost = (t: number) => Math.max(0, legExcess(fk(swung(pose, sk, side, t)), base, fit, side) - L.slack) + L.lean * Math.abs(t);
  let best = 0;
  let low = now;
  for (let i = -L.steps; i <= L.steps; i++) {
    const t = (L.turn * i) / L.steps;
    const c = cost(t);
    if (c < low - 1e-9 || (Math.abs(c - low) <= 1e-9 && Math.abs(t) < Math.abs(best))) {
      low = c;
      best = t;
    }
  }
  if (best === 0) return 0;
  let span = L.turn / L.steps;
  for (let k = 0; k < L.refine; k++) {
    span /= 2;
    for (const t of [best - span, best + span]) {
      const c = cost(t);
      if (c < low) {
        low = c;
        best = t;
      }
    }
  }
  return best;
}

export function fitBody(
  pose: Pose,
  fit: Fit,
  held: Partial<Record<Side, boolean>>,
): void {
  fitArms(pose, fk(pose), fit, held);
}

// `aL`/`aR` swing a leg out to its own side about the hip (radians), for a foot in the air only (the bake's choice):
// a swinging leg kept clear of the other leg where the move's own path brings it across.
export type Bend = { L?: Hold; R?: Hold; kL?: number; kR?: number; aL?: number; aR?: number; head?: [number, number]; drape?: Record<string, number> };

export function bend(pose: Pose, b: Bend, w: number): void {
  if (w <= 0) return;
  for (const side of SIDES) {
    const k = b[side === "L" ? "kL" : "kR"];
    if (!k) continue;
    const out = swung(pose, fk(pose), side, w * k);
    pose.joints[`thigh.${side}`] = out.joints[`thigh.${side}`];
    pose.joints[`foot.${side}`] = out.joints[`foot.${side}`];
  }
  for (const side of SIDES) {
    const a = b[side === "L" ? "aL" : "aR"];
    if (!a) continue;
    const j = pose.joints[`thigh.${side}`];
    pose.joints[`thigh.${side}`] = [j[0], j[1], j[2] + w * a * (side === "L" ? 1 : -1)];
  }
  if (b.head) {
    const h = pose.joints.head;
    pose.joints.head = [h[0] + w * b.head[0], h[1] + w * b.head[1], h[2]];
  }
  for (const side of SIDES) {
    const h = b[side];
    if (!h) continue;
    let out = pose;
    if (h.slide[0] || h.slide[1] || h.slide[2]) {
      const sk = fk(out);
      const by = new THREE.Vector3(...h.slide).multiplyScalar(w).applyQuaternion(worldQuat(sk, "chest"));
      out = slid(out, sk, side, by);
    }
    if (h.turn) out = turned(out, fk(out), side, w * h.turn);
    for (const j of [`upperArm.${side}`, `forearm.${side}`, `hand.${side}`] as JointName[]) pose.joints[j] = out.joints[j];
  }
  if (b.drape) {
    // On top of the move's own drape (hair it lays out), if it has one.
    const d: Record<string, number> = { ...pose.drape };
    for (const [key, v] of Object.entries(b.drape)) if (v) d[key] = (d[key] ?? 0) + w * v;
    if (Object.keys(d).length) pose.drape = d;
  }
}

export function fitArms(
  pose: Pose,
  base: Skeleton,
  fit: Fit,
  held: Partial<Record<Side, boolean>>,
): void {
  const together =
    point(base, "hand.L", -PALM).distanceTo(point(base, "hand.R", -PALM)) <
    FIT.pair;
  for (let round = 0; round < FIT.rounds; round++) {
    const sk = fk(pose);
    const shared = together
      ? bigger(
          handNeed(sk, base, fit, "L", !!held.L),
          handNeed(sk, base, fit, "R", !!held.R),
        )
      : null;
    let moved = false;
    for (const side of SIDES)
      moved = fitSide(pose, base, fit, side, !!held[side], shared) || moved;
    if (!moved) break;
  }
}
