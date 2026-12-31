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
import { kneelLow } from "../plaj/pose";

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
  // A tall thing set down from a chair stands this far out from the hips and this far ahead of them.
  chairSide: 0.42,
  chairAhead: 0.14,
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
/// pick-up is the same, run back. The hand carries the thing to a natural spot it can reach (setSpot), the body leaning
/// in a little at most, lets go there and comes back to rest as the body straightens; the thing stays exactly where the
/// hand let it go.
export function setDown(base: Frame, k: number): Frame {
  const held = inHands(base);
  if (!held.length || k <= 0) return base;
  const f: Frame = { ...base, hands: { ...base.hands }, held: [...base.held] };
  const y = liftOf(base);
  const carry = smooth(Math.min(1, k / SET_DOWN.reach));
  // Leaning in over the reach and back up after the release, and the hand from the drop back to rest.
  const back = smooth(Math.min(1, Math.max(0, (k - SET_DOWN.release) / (1 - SET_DOWN.release))));
  const rest = restHands(base);
  const plans = held.map((h) => setSpot(base, h, y));
  const lean = Math.max(0, ...plans.map((p) => p.lean));
  const down = carry * (1 - back);
  // Standing, a spot at the feet out of reach is reached with a short kneel, eased down and back up.
  if (plans.some((p) => p.kneel)) Object.assign(f, kneelDown(f, smooth(down)));
  if (lean > 0) f.body = leaned(f.body, lean * down);
  held.forEach((h, i) => {
    const plan = plans[i];
    // Over what stands between (a chair's arm): the thing and the hand rise a little on the way and come down onto the spot.
    const arc = ARC * Math.sin(Math.PI * carry);
    const at: Vec3 = lerp3(h.at, plan.at, carry);
    at[1] += arc;
    const rot: Vec3 = h.held.rot ? lerp3(h.held.rot, plan.rot, carry) : plan.rot;
    f.held[h.index] = { ...h.held, hand: null, at, rot };
    // The hand goes with it from its grip to where it lets go (the thing turned upright is let go of near its top).
    const p = lerp3(plan.grip, plan.release, carry);
    p[1] += arc;
    const r = rest[h.side].p;
    const was = base.hands[h.side];
    f.hands[h.side] = {
      p: lerp3(p, r, back),
      w: 1 - back,
      arm: 1 - back,
      elbow: was?.elbow ?? [h.side === "L" ? 0.8 : -0.8, -1, -0.3],
      wrist: was?.wrist,
    };
  });
  return f;
}

function lerp3(a: Vec3, b: Vec3, k: number): Vec3 {
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
}

/// How far the set-down leans the upper body forward (rad, spine and chest): at most `seated` on a chair or a bench,
/// at most `low` kneeling, crouching, sitting on the ground or standing; never a deep fold.
export const LEAN = { seated: 0.35, low: 0.6, step: 0.05, spine: 0.6, chest: 0.4, head: -0.35, margin: 0.01, chair: 0.3, tall: 0.7 };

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

/// Where a held thing is set down: its drop point (world, its origin), its rotation there, the lean that reaches it,
/// and where the hand grips it before and lets go of it after (frame points).
type Spot = { at: Vec3; rot: Vec3; lean: number; kneel: boolean; grip: Vec3; release: Vec3; surface: number };

const spots = new WeakMap<Frame, Map<number, Spot>>();

// How high the carry arcs on its way to the spot (m), and how far a standing body pitches over its short kneel.
const ARC = 0.1;
const KNEEL_PITCH = 0.3;
// How much lower than the beach's kneel the set-down's short kneel sits (m): down on one knee, close to the ground.
const KNEEL_DROP = 0.28;

function kneelDown(f: Frame, k: number): Frame {
  const out = kneelLow({ ...f, feet: { ...f.feet } }, k, KNEEL_PITCH);
  const h = out.body.hips;
  out.body = { ...out.body, hips: [h[0], h[1] - KNEEL_DROP * k, h[2]] };
  return out;
}

// A thing longer than this stands upright when it is set down (a guitar, against the side of the seat).
const UPRIGHT = 0.6;

/// The natural spots a held thing goes to, best first, by the pose's class (on its holding hand's side): a flat thing on
/// the lap or the belly; seated on a chair, a tall thing upright against the seat's side, else on the ground beside the
/// knee or in front of the knees; kneeling, crouching or sitting on the ground, in front of or beside the knees; standing,
/// at the feet beside the holding foot. Each is reached with the least lean within the pose's cap; if none is, the
/// nearest is drawn in towards the shoulder until it is (never a deep fold, never a reach behind the body).
function setSpot(base: Frame, h: ReturnType<typeof inHands>[number], y: number): Spot {
  let byFrame = spots.get(base);
  if (!byFrame) {
    byFrame = new Map();
    spots.set(base, byFrame);
  }
  const hit = byFrame.get(h.index);
  if (hit) return hit;
  const kind = h.held.kind;
  const scale = h.held.scale ?? 1;
  const sk = fk(base.body);
  // Standing only when the hips stand tall over the feet: a reclined reader on a lounger reads as upright to poseOf,
  // and kneeling it down would fold its legs; it sets its book down as a seated body does.
  const own = poseOf(base);
  const footY = Math.min(jointPoint(sk, "foot.L").y, jointPoint(sk, "foot.R").y);
  const pose: Pose = own === "standing" && jointPoint(sk, "hips").y - footY < LEAN.tall ? "sitting" : own;
  const s = h.side === "L" ? 1 : -1;
  const was = base.hands[h.side];
  const grip: Vec3 = was?.w ? was.p : [h.at[0], h.at[1] - y, h.at[2]];
  const hips = jointPoint(sk, "hips");
  const ground = (lx: number, lz: number) => {
    const w = toWorld(base, [lx, 0, lz]);
    return { x: w[0], z: w[2], floor: floorAt(w[0], w[2]) };
  };
  const box = localBox(kind, scale);
  const size = box.getSize(new THREE.Vector3());
  const upright = Math.max(size.x, size.y, size.z) > UPRIGHT;
  const onChair = pose === "sitting" && hips.y - Math.min(jointPoint(sk, "foot.L").y, jointPoint(sk, "foot.R").y) > LEAN.chair;
  const cap = onChair ? LEAN.seated : LEAN.low;
  const reach = ARM_UPPER + ARM_LOWER - REACH_SLACK - LEAN.margin;
  type Candidate = { at: Vec3; rot: Vec3; release: Vec3; surface: number };
  const flat = dropOf(base, kind, h.side, scale);
  const lying = pose === "lying";
  const keep: Vec3 = h.held.rot ?? [0, 0, 0];
  // On the ground at (lx, lz) of the body's own frame: as held (translated), or upright, leaning on the seat's side.
  const onGround = (lx: number, lz: number, stand: boolean): Candidate => {
    const g = ground(lx, lz);
    // Neck up, its top leaning a little in towards the body.
    const rot: Vec3 = stand ? [0, 0, Math.PI / 2 + s * 0.12] : keep;
    const lift = -lowestOf(kind, scale, rot);
    const at: Vec3 = [g.x, g.floor + lift, g.z];
    const release: Vec3 = stand ? releaseNear(at, rot, base.heading, box, y) : [grip[0] + at[0] - h.at[0], grip[1] + at[1] - h.at[1], grip[2] + at[2] - h.at[2]];
    return { at, rot, release, surface: g.floor };
  };
  const candidates: Candidate[] = [];
  const knee = jointPoint(sk, s > 0 ? "shin.L" : "shin.R");
  const knees = jointPoint(sk, "shin.L").add(jointPoint(sk, "shin.R")).multiplyScalar(0.5);
  const foot = jointPoint(sk, s > 0 ? "foot.L" : "foot.R");
  if (FLAT.test(kind) && pose !== "standing") candidates.push({ at: flat.at, rot: flat.rot, release: [grip[0] + flat.at[0] - h.at[0], grip[1] + flat.at[1] - h.at[1], grip[2] + flat.at[2] - h.at[2]], surface: flat.surface });
  if (lying) candidates.push(onGround(hips.x + s * SET_DOWN.side, hips.z, false));
  else if (onChair) {
    // Clear of the seat's arm and its front leg, beside the knee, leaning in against the seat's side.
    if (upright) candidates.push(onGround(hips.x + s * (SET_DOWN.chairSide + size.z / 2), hips.z + SET_DOWN.chairAhead, true));
    candidates.push(onGround(knee.x + s * 0.2, knee.z + 0.05, false), onGround(knees.x + s * 0.1, knees.z + 0.2, false));
  } else if (pose === "sitting") candidates.push(onGround(knees.x + s * 0.12, knees.z + 0.22, upright), onGround(knee.x + s * 0.22, knee.z, upright));
  else candidates.push(onGround(foot.x + s * SET_DOWN.side * 0.8, foot.z + SET_DOWN.ahead, upright), onGround(foot.x + s * 0.12, foot.z + 0.3, upright));
  // Standing, the short kneel's own spots: in front of and beside its forward knee (the knee where its legs put it).
  const kneelFrame = pose === "standing" ? kneelDown(base, 1) : null;
  const kneeled = kneelFrame ? kneelFrame.body : null;
  const low: Candidate[] = [];
  if (kneelFrame) {
    const ks = solve({ ...kneelFrame, hands: {} }).skeleton;
    const kl = jointPoint(ks, "shin.L");
    const kr = jointPoint(ks, "shin.R");
    const front = kl.z >= kr.z ? kl : kr;
    low.push(onGround(front.x + s * 0.14, front.z + 0.16, upright), onGround(front.x + s * 0.24, front.z, upright));
  }
  const bodyAt = (kneel: boolean, lean: number) => leaned(kneel && kneeled ? kneeled : base.body, lean);
  const gap = (c: Candidate, lean: number, kneel = false) => new THREE.Vector3(...toRoot(base, c.release)).distanceTo(jointPoint(fk(bodyAt(kneel, lean)), `upperArm.${h.side}`)) - reach;
  let spot: Spot | null = null;
  for (const kneel of kneeled ? [false, true] : [false]) {
    for (const c of kneel ? low : candidates) {
      for (let lean = 0; lean <= cap + 1e-9 && !spot; lean += LEAN.step) if (gap(c, lean, kneel) <= 0) spot = { ...c, lean, kneel, grip };
      if (spot) break;
    }
    if (spot) break;
  }
  if (!spot) {
    // The nearest drawn in towards the point under the shoulder, keeping its surface's height.
    const kneel = !!kneeled;
    const best = (kneel ? low : candidates).reduce((a, b) => (gap(b, cap, kneel) < gap(a, cap, kneel) ? b : a));
    const shoulder = toWorld(base, jointPoint(fk(bodyAt(kneel, cap)), `upperArm.${h.side}`).toArray() as Vec3);
    let c = best;
    for (let i = 1; i <= 20 && gap(c, cap, kneel) > 0; i++) {
      const q = i / 20;
      const at: Vec3 = [best.at[0] + (shoulder[0] - best.at[0]) * q, best.at[1], best.at[2] + (shoulder[2] - best.at[2]) * q];
      const d: Vec3 = [at[0] - best.at[0], 0, at[2] - best.at[2]];
      c = { at, rot: best.rot, release: [best.release[0] + d[0], best.release[1], best.release[2] + d[2]], surface: best.surface };
    }
    spot = { ...c, lean: cap, kneel, grip };
  }
  byFrame.set(h.index, spot);
  return spot;
}

/// The surface a held thing rests on once set down (world height).
export function setDownSurface(base: Frame, h: ReturnType<typeof inHands>[number]): number {
  return setSpot(base, h, liftOf(base)).surface;
}

const boxes = new Map<string, THREE.Box3>();

function localBox(kind: string, scale: number): THREE.Box3 {
  let b = boxes.get(kind);
  if (!b) {
    const o = hasProp(kind) ? buildProp(kind) : null;
    o?.updateMatrixWorld(true);
    b = o ? new THREE.Box3().setFromObject(o) : new THREE.Box3(new THREE.Vector3(), new THREE.Vector3());
    if (b.isEmpty()) b = new THREE.Box3(new THREE.Vector3(), new THREE.Vector3());
    boxes.set(kind, b);
  }
  return b.clone().applyMatrix4(new THREE.Matrix4().makeScale(scale, scale, scale));
}

const lowest = new Map<string, number>();

// How far below its origin a thing reaches when turned by `rot` (a held thing's rotation; the heading turns it about the
// vertical, which leaves heights alone), measured on its model's own geometry, as it rests on a surface.
function lowestOf(kind: string, scale: number, rot: Vec3): number {
  const key = `${kind}|${scale}|${rot.map((r) => r.toFixed(4)).join(",")}`;
  let v = lowest.get(key);
  if (v === undefined) {
    const o = hasProp(kind) ? buildProp(kind) : null;
    if (o) {
      o.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(), new THREE.Quaternion().setFromEuler(new THREE.Euler(rot[0], rot[1], rot[2], "YXZ")), new THREE.Vector3(scale, scale, scale)));
      o.updateMatrixWorld(true);
    }
    v = o ? new THREE.Box3().setFromObject(o).min.y : 0;
    if (lowest.size > 256) lowest.clear();
    lowest.set(key, v);
  }
  return v;
}

// Where the hand lets go of a thing standing upright: near its top, on its long axis (a frame point).
function releaseNear(at: Vec3, rot: Vec3, heading: number, box: THREE.Box3, y: number): Vec3 {
  const longX = box.max.x - box.min.x >= Math.max(box.max.y - box.min.y, box.max.z - box.min.z);
  const local = longX ? new THREE.Vector3(box.min.x + (box.max.x - box.min.x) * 0.8, 0, 0) : new THREE.Vector3(0, box.min.y + (box.max.y - box.min.y) * 0.8, 0);
  const p = local.applyEuler(new THREE.Euler(rot[0], heading + rot[1], rot[2], "YXZ"));
  return [at[0] + p.x, at[1] + p.y - y, at[2] + p.z];
}
