import * as THREE from "three";
import { emptyPose, mix, type Pose, type Vec3 } from "../character/pose";
import { JOINTS, ORDER } from "../character/rig";
import { aimHead, fk, NECK_SHARE, palmPoint, solveArm, solveLeg, type Side, type Skeleton } from "./ik";
import { ISO } from "../scene/camera";
import { angleLerp } from "./path";
import { bend, fitBody, type Bend, type Fit } from "./fit";

export const ELBOW_OUT = 0.45;
export const ELBOW_DOWN = 1.0;
export const ELBOW_BACK = 0.35;
export const KNEE_FORWARD: Vec3 = [0, 0.15, 1];
export const ARC_GAIN = 0.3;
export const ARC_MAX = 0.22;
export const ARC_UP = 0.75;
export const ARC_AHEAD = 0.66;

// `arm`: how much the reach solver drives the arm over the pose's own arm (solve, armFrom); `w` when unset. A blend
// between a frame with a reach and one without sets it, so the arm hands over between the two as smoothly as the
// palm does.
export type Hand = { p: Vec3; w: number; elbow?: Vec3; twist?: number; wrist?: Vec3; blended?: boolean; arm?: number };
export type Foot = { p: Vec3; knee?: Vec3; yaw?: number; toe?: number; slide?: boolean };

export type HeldKind = string;

export type Held = {
  kind: HeldKind;
  hand: Side | null;
  at?: Vec3;
  rot?: Vec3;
  scale?: number;
  stretch?: number;
  opacity: number;
  pose?: number;
  tint?: string;
};

export type MarkKind = "think" | "talk" | "queue" | "lock" | "zzz" | "doze" | "question" | "idea" | "orb_red" | "wave";

export type Mark = { kind: MarkKind; k: number; n?: number };

export type Frame = {
  x: number;
  y: number;
  heading: number;
  body: Pose;
  hands: Partial<Record<Side, Hand>>;
  feet: Partial<Record<Side, Foot>>;
  look: { p: Vec3; w: number } | null;
  held: Held[];
  marks: Mark[];
  opacity: number;
  eyes?: number;
  lids?: number;
  rootY?: number;
  floor?: boolean;
  planted?: boolean;
  face?: number;
  open?: number;
  upright?: number;
};

export type Solved = {
  x: number;
  y: number;
  heading: number;
  pose: Pose;
  skeleton: Skeleton;
  reach: Partial<Record<Side, number>>;
  held: Held[];
  marks: Mark[];
  opacity: number;
  eyes: number;
  lids: number;
  rootY: number;
};

export function frame(x: number, y: number, heading: number, body: Pose): Frame {
  return { x, y, heading, body, hands: {}, feet: {}, look: null, held: [], marks: [], opacity: 1 };
}

export function clonePose(p: Pose): Pose {
  const out = emptyPose();
  for (const n of JOINTS) out.joints[n] = [...p.joints[n]] as Vec3;
  out.hips = [...p.hips] as Vec3;
  if (p.drape) out.drape = { ...p.drape };
  return out;
}

export function rootMatrix(x: number, y: number, heading: number, rootY = 0): THREE.Matrix4 {
  return new THREE.Matrix4().compose(new THREE.Vector3(x, rootY, y), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), heading), new THREE.Vector3(1, 1, 1));
}

export function toWorld(f: Pick<Frame, "x" | "y" | "heading">, local: Vec3): Vec3 {
  const c = Math.cos(f.heading);
  const s = Math.sin(f.heading);
  return [f.x + local[0] * c + local[2] * s, local[1], f.y - local[0] * s + local[2] * c];
}

export function toRoot(f: Pick<Frame, "x" | "y" | "heading">, world: Vec3): Vec3 {
  const dx = world[0] - f.x;
  const dz = world[2] - f.y;
  const c = Math.cos(f.heading);
  const s = Math.sin(f.heading);
  return [dx * c - dz * s, world[1], dx * s + dz * c];
}

export function dirToWorld(heading: number, local: Vec3): Vec3 {
  const c = Math.cos(heading);
  const s = Math.sin(heading);
  return [local[0] * c + local[2] * s, local[1], -local[0] * s + local[2] * c];
}

function elbowDefault(side: Side): Vec3 {
  return [side === "L" ? ELBOW_OUT : -ELBOW_OUT, -ELBOW_DOWN, -ELBOW_BACK];
}

function clamp01(v: number): number {
  return Math.min(1, Math.max(0, v));
}

function lerp3(a: Vec3, b: Vec3, k: number): Vec3 {
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
}

export function restHands(f: Frame): Record<Side, Hand> {
  const sk = fk(f.body);
  const out = {} as Record<Side, Hand>;
  for (const side of ["L", "R"] as const) {
    const p = palmPoint(sk, side);
    out[side] = { p: toWorld(f, [p.x, p.y, p.z]), w: 0, elbow: elbowDefault(side) };
  }
  return out;
}

function armOf(h: Hand | undefined): number {
  return h ? clamp01(h.arm ?? h.w) : 0;
}

function fullHand(f: Frame, side: Side, rest: Record<Side, Hand> | null): Hand {
  const h = f.hands[side];
  const r = rest ? rest[side] : restHands(f)[side];
  if (!h) return r;
  return { p: h.p, w: h.w, elbow: h.elbow ?? elbowDefault(side), twist: h.twist ?? 0, wrist: h.wrist ?? [0, 0, 0] };
}

function blendHeld(a: Held[], b: Held[], k: number): Held[] {
  const out: Held[] = [];
  const used = new Set<number>();
  for (const h of a) {
    const j = b.findIndex((x, i) => !used.has(i) && x.kind === h.kind);
    if (j < 0) {
      out.push({ ...h, opacity: h.opacity * (1 - k) });
      continue;
    }
    used.add(j);
    const o = b[j];
    const pick = k < 0.5 ? h : o;
    out.push({
      ...pick,
      at: h.at && o.at ? lerp3(h.at, o.at, k) : pick.at,
      rot: h.rot && o.rot ? lerp3(h.rot, o.rot, k) : pick.rot,
      opacity: h.opacity + (o.opacity - h.opacity) * k,
    });
  }
  b.forEach((h, i) => {
    if (!used.has(i)) out.push({ ...h, opacity: h.opacity * k });
  });
  return out.filter((h) => h.opacity > 0.001);
}

function blendMarks(a: Mark[], b: Mark[], k: number): Mark[] {
  const out: Mark[] = [];
  for (const m of a) {
    const o = b.find((x) => x.kind === m.kind);
    out.push({ ...m, k: o ? m.k + (o.k - m.k) * k : m.k * (1 - k) });
  }
  for (const m of b) if (!a.some((x) => x.kind === m.kind)) out.push({ ...m, k: m.k * k });
  return out.filter((m) => m.k > 0.001);
}

export function blend(a: Frame, b: Frame, k: number): Frame {
  if (k <= 0) return a;
  if (k >= 1) return b;
  const ra = restHands(a);
  const rb = restHands(b);
  const hands: Partial<Record<Side, Hand>> = {};
  for (const side of ["L", "R"] as const) {
    if (!a.hands[side] && !b.hands[side]) continue;
    const ha = fullHand(a, side, ra);
    const hb = fullHand(b, side, rb);
    const ea = a.hands[side] ? lerp3(ra[side].p, ha.p, clamp01(ha.w)) : ra[side].p;
    const eb = b.hands[side] ? lerp3(rb[side].p, hb.p, clamp01(hb.w)) : rb[side].p;
    const span = Math.hypot(eb[0] - ea[0], eb[1] - ea[1], eb[2] - ea[2]);
    const arc = Math.min(ARC_MAX, ARC_GAIN * span) * Math.sin(Math.PI * k);
    const mid = angleLerp(a.heading, b.heading, k);
    const along = lerp3(ea, eb, k);
    hands[side] = {
      p: [along[0] + Math.sin(mid) * arc * ARC_AHEAD, along[1] + arc * ARC_UP, along[2] + Math.cos(mid) * arc * ARC_AHEAD],
      w: 1,
      elbow: lerp3(ha.elbow ?? elbowDefault(side), hb.elbow ?? elbowDefault(side), k),
      twist: (ha.twist ?? 0) + ((hb.twist ?? 0) - (ha.twist ?? 0)) * k,
      wrist: lerp3(ha.wrist ?? [0, 0, 0], hb.wrist ?? [0, 0, 0], k),
      blended: true,
      arm: armOf(a.hands[side]) + (armOf(b.hands[side]) - armOf(a.hands[side])) * k,
    };
  }
  const x = a.x + (b.x - a.x) * k;
  const y = a.y + (b.y - a.y) * k;
  const heading = angleLerp(a.heading, b.heading, k);
  const feet: Partial<Record<Side, Foot>> = {};
  for (const side of ["L", "R"] as const) {
    const fa = a.feet[side];
    const fb = b.feet[side];
    if (!fa && !fb) continue;
    const da = fa ?? defaultFoot(a, side);
    const db = fb ?? defaultFoot(b, side);
    feet[side] = {
      p: lerp3(da.p, db.p, k),
      knee: lerp3(da.knee ?? KNEE_FORWARD, db.knee ?? KNEE_FORWARD, k),
      yaw: (da.yaw ?? 0) + ((db.yaw ?? 0) - (da.yaw ?? 0)) * k,
      toe: (da.toe ?? 0) + ((db.toe ?? 0) - (da.toe ?? 0)) * k,
    };
  }
  let look: Frame["look"] = null;
  if (a.look || b.look) {
    const la = a.look ?? { p: b.look!.p, w: 0 };
    const lb = b.look ?? { p: a.look!.p, w: 0 };
    look = { p: lerp3(la.p, lb.p, k), w: la.w + (lb.w - la.w) * k };
  }
  return {
    x,
    y,
    heading,
    body: mix(a.body, b.body, k),
    hands,
    feet,
    look,
    held: blendHeld(a.held, b.held, k),
    marks: blendMarks(a.marks, b.marks, k),
    opacity: a.opacity + (b.opacity - a.opacity) * k,
    eyes: a.eyes === undefined && b.eyes === undefined ? undefined : (a.eyes ?? b.eyes ?? 1) + ((b.eyes ?? a.eyes ?? 1) - (a.eyes ?? b.eyes ?? 1)) * k,
    rootY: (a.rootY ?? 0) + ((b.rootY ?? 0) - (a.rootY ?? 0)) * k,
    lids: (a.lids ?? 0) + ((b.lids ?? 0) - (a.lids ?? 0)) * k,
    face: a.face === undefined && b.face === undefined ? undefined : (a.face ?? 0) + ((b.face ?? 0) - (a.face ?? 0)) * k,
    open: a.open === undefined && b.open === undefined ? undefined : (a.open ?? 0) + ((b.open ?? 0) - (a.open ?? 0)) * k,
    upright: a.upright === undefined && b.upright === undefined ? undefined : (a.upright ?? 0) + ((b.upright ?? 0) - (a.upright ?? 0)) * k,
  };
}

function defaultFoot(f: Frame, side: Side): Foot {
  const sk = fk(f.body);
  const p = sk[`foot.${side}`].elements;
  return { p: [p[12], p[13], p[14]], knee: KNEE_FORWARD, yaw: 0, toe: 0 };
}

export const CAPS = { curl: (20 * Math.PI) / 180, neck: (32 * Math.PI) / 180, up: (18 * Math.PI) / 180, seated: -0.3, band: 0.28 };

export function capTorso(pose: Pose): number {
  const curl = pose.joints.spine[0] + pose.joints.chest[0];
  const upright = Math.min(1, Math.max(0, (pose.hips[1] - CAPS.seated) / CAPS.band));
  const over = (curl - CAPS.curl) * upright * upright * (3 - 2 * upright);
  if (over <= 0) return 0;
  const keep = (curl - over) / curl;
  pose.joints.hips[0] += over;
  pose.joints.spine[0] *= keep;
  pose.joints.chest[0] *= keep;
  return over;
}

export function capNeck(pose: Pose): void {
  const pitch = pose.joints.neck[0] + pose.joints.head[0];
  const limit = pitch > 0 ? CAPS.neck : CAPS.up;
  if (Math.abs(pitch) <= limit) return;
  const keep = limit / Math.abs(pitch);
  pose.joints.neck[0] *= keep;
  pose.joints.head[0] *= keep;
}

export const FACE = { max: (50 * Math.PI) / 180, reach: (50 * Math.PI) / 180, strong: (30 * Math.PI) / 180, yaw: (64 * Math.PI) / 180, upright: (4 * Math.PI) / 180 };

export const TWIST = { keep: (50 * Math.PI) / 180, max: (18 * Math.PI) / 180, spine: 0.4 };

export function openToCamera(pose: Pose, heading: number, w: number): void {
  const chest = new THREE.Vector3(0, 0, 1).transformDirection(fk(pose).chest);
  const c = Math.cos(heading);
  const s = Math.sin(heading);
  const gap = Math.atan2(Math.sin(Math.atan2(ISO.x * c - ISO.z * s, ISO.x * s + ISO.z * c) - Math.atan2(chest.x, chest.z)), Math.cos(Math.atan2(ISO.x * c - ISO.z * s, ISO.x * s + ISO.z * c) - Math.atan2(chest.x, chest.z)));
  if (Math.abs(gap) <= TWIST.keep) return;
  const turn = Math.sign(gap) * Math.min(Math.abs(gap) - TWIST.keep, TWIST.max) * Math.min(1, w);
  pose.joints.spine = [pose.joints.spine[0], pose.joints.spine[1] + turn * TWIST.spine, pose.joints.spine[2]];
  pose.joints.chest = [pose.joints.chest[0], pose.joints.chest[1] + turn * (1 - TWIST.spine), pose.joints.chest[2]];
}

function cameraIn(heading: number): THREE.Vector3 {
  const c = Math.cos(heading);
  const s = Math.sin(heading);
  return new THREE.Vector3(ISO.x * c - ISO.z * s, ISO.y, ISO.x * s + ISO.z * c);
}

export function faceGap(pose: Pose, heading: number): number {
  return new THREE.Vector3(0, 0, 1).transformDirection(fk(pose).head).angleTo(cameraIn(heading));
}

export function faceCamera(pose: Pose, heading: number, w: number): void {
  const sk = fk(pose);
  const ahead = new THREE.Vector3(0, 0, 1).transformDirection(sk.head);
  const c = Math.cos(heading);
  const s = Math.sin(heading);
  const cam = new THREE.Vector3(ISO.x * c - ISO.z * s, ISO.y, ISO.x * s + ISO.z * c);
  const gap = ahead.angleTo(cam);
  const max = FACE.max - FACE.strong * Math.min(1, Math.max(0, w - 1));
  if (gap <= max) return;
  const axis = ahead.clone().cross(cam);
  if (axis.lengthSq() < 1e-9) return;
  const dir = ahead.clone().applyAxisAngle(axis.normalize(), Math.min(gap - max, FACE.reach + FACE.strong * Math.min(1, Math.max(0, w - 1))));
  const inv = new THREE.Matrix4().extractRotation(sk.chest).invert();
  const angles = (v: THREE.Vector3): [number, number] => {
    const d = v.clone().applyMatrix4(inv);
    return [-Math.atan2(d.y, Math.hypot(d.x, d.z)), Math.atan2(d.x, d.z)];
  };
  const [p0, y0] = angles(ahead);
  const [p1, y1] = angles(dir);
  const k = Math.min(1, w);
  const dp = (p1 - p0) * k;
  const neck = pose.joints.neck;
  const head = pose.joints.head;
  const yaw = neck[1] + head[1];
  const want = yaw + Math.atan2(Math.sin(y1 - y0), Math.cos(y1 - y0)) * k;
  const dy = Math.abs(want) <= FACE.yaw ? want - yaw : Math.abs(yaw) >= FACE.yaw ? 0 : Math.sign(want) * FACE.yaw - yaw;
  pose.joints.neck = [neck[0] + dp * NECK_SHARE, neck[1] + dy * NECK_SHARE, neck[2]];
  pose.joints.head = [head[0] + dp * (1 - NECK_SHARE), head[1] + dy * (1 - NECK_SHARE), head[2]];
}

export function posture(f: Frame): Pose {
  const pose = clonePose(f.body);
  const hinge = capTorso(pose);
  for (const side of ["L", "R"] as const) if (!f.feet[side]) pose.joints[`thigh.${side}`][0] -= hinge;
  capNeck(pose);
  const sk = fk(pose);
  for (const side of ["L", "R"] as const) {
    const ft = f.feet[side];
    if (!ft) continue;
    solveLeg(pose, sk, side, { ankle: new THREE.Vector3(...ft.p), knee: new THREE.Vector3(...(ft.knee ?? KNEE_FORWARD)), footYaw: ft.yaw, toe: ft.toe });
  }
  if (f.look && f.look.w > 0) {
    const t = toRoot(f, f.look.p);
    aimHead(pose, sk, new THREE.Vector3(t[0], t[1], t[2]), f.look.w);
    capNeck(pose);
  }
  if (f.face && f.face > 0) {
    if (f.open && f.open > 0) openToCamera(pose, f.heading, f.open);
    faceCamera(pose, f.heading, f.face);
    capNeck(pose);
    if (f.upright && f.upright > 0) {
      const left = faceGap(pose, f.heading) - (FACE.max - FACE.strong * Math.min(1, Math.max(0, f.face - 1)));
      if (left > 0) {
        const lift = Math.min(left, FACE.upright) * Math.min(1, f.upright);
        pose.joints.spine = [pose.joints.spine[0] - lift / 2, pose.joints.spine[1], pose.joints.spine[2]];
        pose.joints.chest = [pose.joints.chest[0] - lift / 2, pose.joints.chest[1], pose.joints.chest[2]];
        faceCamera(pose, f.heading, f.face);
        capNeck(pose);
      }
    }
  }
  return pose;
}

// The arm chain a reach drives. A reach of low weight blends the solved arm with the pose's own arm (the upper arm by
// rotation, the elbow bend, forearm twist and wrist by angle; armShare), so a hand that starts or stops reaching
// moves out of the pose it was in. The solver alone sets the elbow's roll, the forearm's twist and the
// wrist outright at any weight, and a reach that begins at weight 0 popped the wrist by up to 75° in one frame.
const ARM = ["upperArm", "forearm", "hand"] as const;

// A reach whose palm must keep its straight path to the rest palm until its weight is nearly gone (a venue robot
// letting go of a plate beside a guest's hand) sets its hand at full weight on the lerped target and its `arm` to
// armShare(w): the solved arm all the way down to `ARM_IN`, easing into the pose's own arm only near zero.
export const ARM_IN = 0.3;

// A robot's reach as it always was: every hand under full weight moves its palm on the straight line from its rest to
// its hold (solve's lerped target) and eases into the robot's own arm only near zero (armShare), so a hand
// taking hold or letting go beside a counter, a ledge or a guest's hand never swings through it. The venue robots'
// own hand code calls this on their frames.
export function straightReach(f: Frame): Frame {
  for (const side of ["L", "R"] as const) {
    const h = f.hands[side];
    // solve lerps the palm's target from its rest by `w`; `arm` keeps the solved arm on it down to ARM_IN.
    if (h && h.w < 1 && h.arm === undefined) f.hands[side] = { ...h, arm: armShare(Math.max(0, h.w)) };
  }
  return f;
}

export function armShare(w: number): number {
  const k = Math.min(1, Math.max(0, w / ARM_IN));
  return k * k * (3 - 2 * k);
}
const armQ = { a: new THREE.Quaternion(), b: new THREE.Quaternion(), e: new THREE.Euler() };

// `share` for the arm's reach, the upper arm and the elbow bend, `w` for the forearm's twist and the wrist.
function armFrom(pose: Pose, side: Side, own: Vec3[], share: number, w: number): void {
  ARM.forEach((j, k) => {
    const name = `${j}.${side}` as const;
    const solved = pose.joints[name];
    const a = own[k];
    if (j === "hand") {
      pose.joints[name] = lerp3(a, solved, w);
      return;
    }
    if (j === "forearm") {
      pose.joints[name] = [a[0] + (solved[0] - a[0]) * share, a[1] + (solved[1] - a[1]) * w, a[2] + (solved[2] - a[2]) * share];
      return;
    }
    const order = ORDER[name] ?? "XYZ";
    armQ.a.setFromEuler(armQ.e.set(a[0], a[1], a[2], order));
    armQ.b.setFromEuler(armQ.e.set(solved[0], solved[1], solved[2], order));
    armQ.e.setFromQuaternion(armQ.a.slerp(armQ.b, share), order);
    pose.joints[name] = [armQ.e.x, armQ.e.y, armQ.e.z];
  });
}

export function solve(f: Frame, fit: Fit | null = null, bent: { bend: Bend; w: number } | null = null): Solved {
  const pose = posture(f);
  const reach: Partial<Record<Side, number>> = {};
  const sides = (["L", "R"] as const).filter((s) => f.hands[s]);
  if (sides.length) {
    const sk = fk(pose);
    for (const side of sides) {
      const h = f.hands[side]!;
      const rest = palmPoint(sk, side);
      const local = toRoot(f, h.p);
      const target = rest.clone().lerp(new THREE.Vector3(local[0], local[1], local[2]), Math.min(1, Math.max(0, h.w)));
      const e = h.elbow ?? elbowDefault(side);
      const w = Math.min(1, Math.max(0, h.arm ?? h.w));
      const own = w < 1 ? ARM.map((j) => [...pose.joints[`${j}.${side}`]] as Vec3) : null;
      reach[side] = solveArm(pose, sk, side, { target, elbow: new THREE.Vector3(e[0], e[1], e[2]), twist: h.twist, wrist: h.wrist });
      if (own) armFrom(pose, side, own, w, w);
    }
  }
  if (fit) fitBody(pose, fit, { L: (f.hands.L?.w ?? 0) >= 0.5, R: (f.hands.R?.w ?? 0) >= 0.5 });
  if (bent) bend(pose, bent.bend, bent.w);
  const skeleton = floorClamp(pose);
  return { x: f.x, y: f.y, heading: f.heading, pose, skeleton, reach, held: f.held, marks: f.marks, opacity: f.opacity, eyes: f.eyes ?? 0, lids: f.lids ?? 0, rootY: f.rootY ?? 0 };
}

export const SOLE = 0.061;
export const TOE = 0.15;
export const HEEL = 0.06;

export function floorClamp(pose: Pose): Skeleton {
  const sk = fk(pose);
  let low = Infinity;
  for (const side of ["L", "R"] as const) {
    for (const z of [-HEEL, TOE]) low = Math.min(low, new THREE.Vector3(0, -SOLE, z).applyMatrix4(sk[`foot.${side}`]).y);
  }
  if (low >= 0) return sk;
  pose.hips = [pose.hips[0], pose.hips[1] - low, pose.hips[2]];
  return fk(pose);
}

export function worldJoint(s: Solved, name: keyof Skeleton, offset: Vec3 = [0, 0, 0]): THREE.Vector3 {
  const p = new THREE.Vector3(offset[0], offset[1], offset[2]).applyMatrix4(s.skeleton[name]);
  return p.applyMatrix4(rootMatrix(s.x, s.y, s.heading, s.rootY));
}
