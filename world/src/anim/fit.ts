import * as THREE from "three";
import type { Pose } from "../character/pose";
import { DIM, ORDER, type JointName } from "../character/rig";
import {
  proportionsFor,
  type Ahead,
  type BodyType,
  type Build,
  type Outward,
  type Proportions,
} from "../character/outfit";
import { ARM_LOWER, ARM_UPPER, PALM, fk, type Side, type Skeleton } from "./ik";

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
};

type V = [number, number, number];

type Shape = { bone: JointName; c: V; h: V };

type Pair = { bone: JointName; was: Shape; now: Shape };

type Part = Pair & { name: string; upper: boolean; against: Pair[] };

export type Fit = { body: BodyType; build: Build; parts: Record<Side, Part[]> };

const SIDES = ["L", "R"] as const;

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
      c: [sx * out("knee"), 0, 0.004],
      h: [P.knee.s / 2, P.knee.s * 0.4, P.knee.s / 2],
    };
    all[`shin.${side}`] = {
      bone: `shin.${side}`,
      c: [sx * out("shin"), -P.shin.len / 2 - 0.035, 0],
      h: [P.shin.w / 2, P.shin.len / 2, P.shin.d / 2],
    };
  }
  return all;
}

function arm(P: Proportions, side: Side): Record<string, Shape> {
  const sx = side === "L" ? 1 : -1;
  const out = (part: Outward) => sx * (P.out?.[part] ?? 0);
  return {
    upperArm: {
      bone: `upperArm.${side}`,
      c: [out("upperArm"), -DIM.upperArm / 2, 0],
      h: [P.upperArm.w / 2, (DIM.upperArm - 0.03) / 2, P.upperArm.d / 2],
    },
    elbow: {
      bone: `forearm.${side}`,
      c: [out("elbow"), 0, 0],
      h: [P.elbow.s / 2, P.elbow.s / 2, P.elbow.s / 2],
    },
    forearm: {
      bone: `forearm.${side}`,
      c: [out("forearm"), -P.forearm.len / 2 - 0.01, 0],
      h: [P.forearm.w / 2, (P.forearm.len - 0.04) / 2, P.forearm.d / 2],
    },
    cuff: {
      bone: `forearm.${side}`,
      c: [out("forearm"), -P.cuff.y, 0],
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
  upperArm: ["waist", "hips", "hem", "thigh.L", "thigh.R"],
  elbow: [
    "chest",
    "waist",
    "hips",
    "hem",
    "thigh.L",
    "thigh.R",
    "knee.L",
    "knee.R",
  ],
  forearm: [
    "chest",
    "waist",
    "hips",
    "hem",
    "thigh.L",
    "thigh.R",
    "knee.L",
    "knee.R",
  ],
  cuff: [
    "chest",
    "waist",
    "hips",
    "hem",
    "thigh.L",
    "thigh.R",
    "knee.L",
    "knee.R",
    "shin.L",
    "shin.R",
  ],
  hand: [
    "chest",
    "waist",
    "hips",
    "hem",
    "thigh.L",
    "thigh.R",
    "knee.L",
    "knee.R",
    "shin.L",
    "shin.R",
  ],
  thumb: [
    "chest",
    "waist",
    "hips",
    "hem",
    "thigh.L",
    "thigh.R",
    "knee.L",
    "knee.R",
    "shin.L",
    "shin.R",
  ],
};

const UPPER = new Set(["upperArm", "elbow"]);

const fits = new Map<string, Fit | null>();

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
  const parts = {} as Record<Side, Part[]>;
  for (const side of SIDES) {
    const am = arm(M, side);
    const ab = arm(B, side);
    parts[side] = Object.keys(am).map((n) => ({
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
  const fit = { body, build, parts };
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
    const mine = boxOf(sk, part.now);
    const then = boxOf(base, part.was);
    let best: Need | null = null;
    for (const s of part.against) {
      const was = apart(then, boxOf(base, s.was));
      const w =
        held && part.bone === `hand.${side}` && was.sep > FIT.touch
          ? 0
          : fade(was.sep);
      if (w <= 0) continue;
      const now = apart(mine, boxOf(sk, s.now));
      const want =
        Math.max(
          was.sep - now.sep,
          part.name === "hand" && was.sep <= FIT.touch ? -Infinity : 0,
        ) * w;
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

function swivel(
  S: THREE.Vector3,
  E: THREE.Vector3,
  P: THREE.Vector3,
  dE: THREE.Vector3,
): { R: THREE.Quaternion } | null {
  const axis = P.clone().sub(S).normalize();
  const a = E.clone().sub(S).projectOnPlane(axis);
  const b = E.clone().add(dE).sub(S).projectOnPlane(axis);
  if (a.lengthSq() < 1e-8 || b.lengthSq() < 1e-8) return null;
  const R = new THREE.Quaternion().setFromAxisAngle(
    axis,
    Math.atan2(a.clone().cross(b).dot(axis), a.dot(b)),
  );
  return { R };
}

function bigger(a: THREE.Vector3, b: THREE.Vector3): THREE.Vector3 {
  return b.length() > a.length() ? b : a;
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
  const face =
    P.distanceTo(new THREE.Vector3(...FIT.mouth).applyMatrix4(sk.head)) <
    FIT.face;
  const near = lower.some((n) => n.part.bone === `hand.${side}`);
  if (held && (face || !near)) {
    let dS = dE.clone();
    for (const n of lower)
      if (n.part.bone === fa)
        dS = bigger(
          dS,
          n.v
            .clone()
            .divideScalar(
              Math.max(FIT.least, 1 - n.at.distanceTo(E) / ARM_LOWER),
            ),
        );
    capped(dS);
    const sw = swivel(S, E, P, dS);
    if (sw) {
      const nu = local(sw.R, qc).multiply(qu);
      setQuat(pose, ua, nu);
      const qh = quatOf(pose, `hand.${side}`);
      setQuat(
        pose,
        `hand.${side}`,
        qf
          .clone()
          .invert()
          .multiply(nu.clone().invert())
          .multiply(qu)
          .multiply(qf)
          .multiply(qh),
      );
      return true;
    }
    return false;
  }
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

export function fitArms(
  pose: Pose,
  fit: Fit,
  held: Partial<Record<Side, boolean>>,
): void {
  const base = fk(pose);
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
