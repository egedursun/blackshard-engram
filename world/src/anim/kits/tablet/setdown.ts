// Setting a held thing down beside the body for the tablet, and picking it up again (TABLET.md "Eli doluysa", the
// owner's decision of 30 Dec 2026): one move for every prop, not one per prop. The hand carries what it holds to a
// drop point the pose offers, lets go, and the thing stays there, resting on that surface; afterwards the same hand
// reaches it, takes it and brings it back into the paused activity's hold.
//
// The drop point by the pose's class (read from the pose itself):
// - sitting: a flat thing (a book, a sketchbook, a plate) on the lap, on the thighs; anything else on the ground
//   beside the feet, on its own side;
// - lying: a flat thing on the belly; anything else on the ground beside the body, at the hip;
// - standing or kneeling: on the ground at the feet, beside the holding foot.
import * as THREE from "three";
import type { Vec3 } from "../../../character/pose";
import { buildProp, hasProp } from "../../../fx/props/index";
import { restHands, solve, toRoot, type Frame, type Held, toWorld } from "../../frame";
import { ARM_LOWER, ARM_UPPER, fk, jointPoint, REACH_SLACK } from "../../ik";
import { smooth } from "../../sequence";
import { floorAt } from "../../spots";

export const SET_DOWN = {
  // The set-down's and the pick-up's span (the tablet move's `set_down` and `pick_up`, which the server times by).
  span: 0.9,
  // The hand reaches the drop point by this share of the span, lets go by the next, and comes back.
  reach: 0.55,
  release: 0.7,
  // How close a prop drawn in the world must come to a gripping hand (its model's box) to count as held.
  near: 0.06,
  side: 0.3,
  ahead: 0.18,
  lap: 0.1,
};

export type Pose = "sitting" | "lying" | "standing";

/// How far a pose's body is drawn above its frame's own heights: its rootY and the floor under it (the actor lifts an
/// unfloored frame onto the floor after the move draws it), so a thing placed in the world sits where the body is.
export function liftOf(f: Frame): number {
  return (f.rootY ?? 0) + (f.floor ? 0 : floorAt(f.x, f.y)) + clampOf(f);
}

/// How far the solver lifts a pose whose feet would go through the floor (frame.ts floorClamp: a kneel), after its
/// hands reached their targets: what the hands hold is lifted with them.
const clamps = new WeakMap<Frame, number>();

export function clampOf(f: Frame): number {
  let c = clamps.get(f);
  if (c === undefined) {
    c = Math.max(0, solve(f).pose.hips[1] - f.body.hips[1]);
    clamps.set(f, c);
  }
  return c;
}

const FLAT = /book|sketch|plate|meal|snack|bowl|tray|pad/;
const UNDER = /towel|blanket/;

export function poseOf(f: Frame): Pose {
  const sk = fk(f.body);
  const up = new THREE.Vector3().setFromMatrixColumn(sk.chest, 1).normalize();
  if (Math.abs(up.y) < 0.55) return "lying";
  const hips = jointPoint(sk, "hips");
  const knee = jointPoint(sk, "shin.L");
  return knee.y > hips.y - 0.22 ? "sitting" : "standing";
}

/// The things a pose's hands hold: those in a hand, and those drawn in the world at a gripping hand.
export function inHands(f: Frame): { held: Held; index: number; side: "L" | "R"; at: Vec3 }[] {
  const out: { held: Held; index: number; side: "L" | "R"; at: Vec3 }[] = [];
  const y = liftOf(f);
  f.held.forEach((h, index) => {
    if (h.hand) {
      const hp = f.hands[h.hand]?.p;
      out.push({ held: h, index, side: h.hand, at: hp ? [hp[0], hp[1] + y, hp[2]] : [f.x, 1, f.y] });
      return;
    }
    if (!h.at) return;
    // What the body lies or sits on (the beach towel, the picnic blanket) is not in a hand.
    if (UNDER.test(h.kind)) return;
    let best: "L" | "R" | null = null;
    let gap = SET_DOWN.near;
    const box = boxOf(h, f.heading);
    for (const side of ["L", "R"] as const) {
      const hand = f.hands[side];
      if (!hand || hand.w < 0.5) continue;
      const d = box.distanceToPoint(new THREE.Vector3(hand.p[0], hand.p[1] + y, hand.p[2]));
      if (d < gap) {
        gap = d;
        best = side;
      }
    }
    if (best) out.push({ held: h, index, side: best, at: h.at });
  });
  return out;
}

const local = new Map<string, THREE.Box3>();

/// A world-placed prop's box, as the held layer draws it (fx/held.ts heldMatrix): its model's own box, made once per
/// kind, carried to where the frame puts it.
function boxOf(h: Held, heading: number): THREE.Box3 {
  let b = local.get(h.kind);
  if (!b) {
    const o = hasProp(h.kind) ? buildProp(h.kind) : null;
    o?.updateMatrixWorld(true);
    b = o ? new THREE.Box3().setFromObject(o) : new THREE.Box3(new THREE.Vector3(), new THREE.Vector3());
    if (b.isEmpty()) b = new THREE.Box3(new THREE.Vector3(), new THREE.Vector3());
    local.set(h.kind, b);
  }
  const r = h.rot ?? [0, 0, 0];
  const k = h.scale ?? 1;
  return b.clone().applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(...h.at!), new THREE.Quaternion().setFromEuler(new THREE.Euler(r[0], heading + r[1], r[2], "YXZ")), new THREE.Vector3(k, k * (h.stretch ?? 1), k)));
}

const bottoms = new Map<string, number>();

/// How far below its origin a prop's model reaches when it stands as built (scale 1): it rests on a surface there.
export function bottomOf(kind: string): number {
  let b = bottoms.get(kind);
  if (b === undefined) {
    const o = hasProp(kind) ? buildProp(kind) : null;
    o?.updateMatrixWorld(true);
    b = o ? -new THREE.Box3().setFromObject(o).min.y : 0;
    bottoms.set(kind, b);
  }
  return b;
}

/// Where a held thing goes down in this pose: the point it rests at (world, its origin) and its rotation there.
export function dropOf(f: Frame, kind: string, side: "L" | "R", scale = 1): { at: Vec3; rot: Vec3; surface: number } {
  const pose = poseOf(f);
  const sk = fk(f.body);
  const y = liftOf(f);
  const s = side === "L" ? 1 : -1;
  const flat = FLAT.test(kind);
  const world = (p: THREE.Vector3): Vec3 => {
    const w = toWorld(f, [p.x, p.y, p.z]);
    return [w[0], w[1] + y, w[2]];
  };
  const rot: Vec3 = [0, 0, 0];
  if (flat && pose !== "standing") {
    // The lap's top (sitting) or the belly (lying): over the thighs' and the hips' bones, in the body's own frame.
    const a = jointPoint(sk, pose === "sitting" ? "thigh.L" : "hips");
    const b = jointPoint(sk, pose === "sitting" ? "thigh.R" : "spine");
    const knee = jointPoint(sk, "shin.L");
    const mid = a.clone().add(b).multiplyScalar(0.5);
    const over = pose === "sitting" ? mid.clone().lerp(new THREE.Vector3(mid.x, mid.y, knee.z), 0.5) : mid;
    const surface = over.y + SET_DOWN.lap;
    const at = world(new THREE.Vector3(over.x, surface + bottomOf(kind) * scale, over.z));
    return { at, rot, surface: surface + y };
  }
  // The ground beside the body: by the feet when standing or sitting, by the hip when lying.
  const anchor = pose === "lying" ? jointPoint(sk, "hips") : jointPoint(sk, side === "L" ? "foot.L" : "foot.R");
  const local = new THREE.Vector3(anchor.x + s * SET_DOWN.side, 0, anchor.z + (pose === "lying" ? 0 : SET_DOWN.ahead));
  const w = toWorld(f, [local.x, 0, local.z]);
  const ground = floorAt(w[0], w[2]);
  return { at: [w[0], ground + bottomOf(kind) * scale, w[2]], rot, surface: ground };
}

/// The paused pose with its held things set down, `k` of the way (0 in the hands, 1 down and the hands free); the
/// pick-up is the same, run back. The hand carries the thing to a drop point it can reach (the body leaning over to
/// it when the pose's own reach falls short), lets go there, and comes back to rest as the body straightens; the thing
/// stays exactly where the hand let it go.
export function setDown(base: Frame, k: number): Frame {
  const held = inHands(base);
  if (!held.length || k <= 0) return base;
  const f: Frame = { ...base, hands: { ...base.hands }, held: [...base.held] };
  const y = liftOf(base);
  const carry = smooth(Math.min(1, k / SET_DOWN.reach));
  // Leaning in over the reach and back up after the release, and the hand from its grip at the drop back to rest.
  const back = smooth(Math.min(1, Math.max(0, (k - SET_DOWN.release) / (1 - SET_DOWN.release))));
  const rest = restHands(base);
  const plans = held.map((h) => reachable(base, h, y));
  const lean = Math.max(0, ...plans.map((p) => p.lean));
  if (lean > 0) f.body = leaned(f.body, lean * carry * (1 - back));
  const sk = fk(f.body);
  const reach = ARM_UPPER + ARM_LOWER - REACH_SLACK - LEAN.margin;
  held.forEach((h, i) => {
    const plan = plans[i];
    let at: Vec3 = [h.at[0] + (plan.at[0] - h.at[0]) * carry, h.at[1] + (plan.at[1] - h.at[1]) * carry, h.at[2] + (plan.at[2] - h.at[2]) * carry];
    // On the way down the hand stays within the arm's reach of the shoulder as the body leans in (a straight path
    // from the lap to the ground swings out past it), and the thing it holds goes with it.
    const hand = new THREE.Vector3(...toRoot(f, [plan.grip[0] + at[0] - h.at[0], plan.grip[1] + at[1] - h.at[1], plan.grip[2] + at[2] - h.at[2]]));
    const shoulder = jointPoint(sk, `upperArm.${h.side}`);
    if (back <= 0 && hand.distanceTo(shoulder) > reach) {
      const inReach = toWorld(f, shoulder.clone().addScaledVector(hand.clone().sub(shoulder).normalize(), reach).toArray() as Vec3);
      at = [inReach[0] - plan.grip[0] + h.at[0], inReach[1] - plan.grip[1] + h.at[1], inReach[2] - plan.grip[2] + h.at[2]];
    }
    const rot: Vec3 = h.held.rot ? (h.held.rot.map((r, k) => r + (plan.rot[k] - r) * carry) as Vec3) : plan.rot;
    f.held[h.index] = { ...h.held, hand: null, at, rot };
    const p: Vec3 = [plan.grip[0] + at[0] - h.at[0], plan.grip[1] + at[1] - h.at[1], plan.grip[2] + at[2] - h.at[2]];
    const r = rest[h.side].p;
    const was = base.hands[h.side];
    f.hands[h.side] = {
      p: [p[0] + (r[0] - p[0]) * back, p[1] + (r[1] - p[1]) * back, p[2] + (r[2] - p[2]) * back],
      w: 1 - back,
      arm: 1 - back,
      elbow: was?.elbow ?? [h.side === "L" ? 0.8 : -0.8, -1, -0.3],
      wrist: was?.wrist,
    };
  });
  return f;
}

/// How far the set-down leans the upper body forward (rad, spine and chest) at most, and the reach it keeps in hand.
export const LEAN = { max: 0.9, step: 0.05, spine: 0.6, chest: 0.4, head: -0.35, margin: 0.01 };

function leaned(body: Frame["body"], a: number): Frame["body"] {
  const joints = { ...body.joints };
  for (const [j, share] of [
    ["spine", LEAN.spine],
    ["chest", LEAN.chest],
    ["head", LEAN.head],
  ] as const) {
    const v = joints[j];
    joints[j] = [v[0] + a * share, v[1], v[2]];
  }
  return { ...body, joints };
}

type Reach = { at: Vec3; rot: Vec3; grip: Vec3; lean: number };

const reachCache = new WeakMap<Frame, Map<number, Reach>>();

/// Where the hand can set a held thing down: the pose's own drop point, reached with the least lean that brings the
/// hand there; if even the deepest lean falls short, the drop point drawn in towards the shoulder until it is in reach.
function reachable(base: Frame, h: ReturnType<typeof inHands>[number], y: number): Reach {
  let byFrame = reachCache.get(base);
  if (!byFrame) {
    byFrame = new Map();
    reachCache.set(base, byFrame);
  }
  const hit = byFrame.get(h.index);
  if (hit) return hit;
  const drop = dropOf(base, h.held.kind, h.side, h.held.scale ?? 1);
  const was = base.hands[h.side];
  const grip: Vec3 = was?.w ? was.p : [h.at[0], h.at[1] - y, h.at[2]];
  const reach = ARM_UPPER + ARM_LOWER - REACH_SLACK - LEAN.margin;
  // The hand's point (root space) when the thing is at `at`.
  const handAt = (at: Vec3) => new THREE.Vector3(...toRoot(base, [grip[0] + at[0] - h.at[0], grip[1] + at[1] - h.at[1], grip[2] + at[2] - h.at[2]]));
  const gap = (at: Vec3, lean: number) => handAt(at).distanceTo(jointPoint(fk(leaned(base.body, lean)), `upperArm.${h.side}`)) - reach;
  let plan: Reach | null = null;
  for (let lean = 0; lean <= LEAN.max + 1e-9 && !plan; lean += LEAN.step) if (gap(drop.at, lean) <= 0) plan = { at: drop.at, rot: drop.rot, grip, lean };
  if (!plan) {
    // In towards the shoulder over the ground (or the lap), keeping the surface's height.
    const shoulder = toWorld(base, jointPoint(fk(leaned(base.body, LEAN.max)), `upperArm.${h.side}`).toArray() as Vec3);
    let at = drop.at;
    for (let i = 1; i <= 20 && gap(at, LEAN.max) > 0; i++) {
      const q = i / 20;
      at = [drop.at[0] + (shoulder[0] - drop.at[0]) * q, drop.at[1], drop.at[2] + (shoulder[2] - drop.at[2]) * q];
    }
    plan = { at, rot: drop.rot, grip, lean: LEAN.max };
  }
  byFrame.set(h.index, plan);
  return plan;
}
