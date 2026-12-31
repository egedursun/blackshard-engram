// The tablet in the engram's hands (TABLET.md "Beden ve duruş"): both hands hold it at chest height and the head tilts
// to the screen, standing, sitting or lying alike. It is laid over a base pose (the paused activity's frame, or the
// engram standing): only the hands, the head's aim and what the hands held change, so a lying pose stays lying and a
// seated one stays seated. The hold is placed in the chest's own frame, which is what lets one rule serve every
// posture: in front of the chest when it stands or sits, above it, towards the face, when it lies.
import * as THREE from "three";
import type { Vec3 } from "../../../character/pose";
import { type Frame, type Held, restHands, solve, toWorld } from "../../frame";
import { ownElbow } from "../arms";
import { palmWorld } from "../../../fx/held";
import { floorAt } from "../../spots";
import { fk, jointPoint } from "../../ik";
import { smooth } from "../../sequence";
import { liftOf } from "./setdown";

export const HOLD = {
  // Where the tablet's centre sits from the upper chest, in the chest's frame (forward, up).
  ahead: 0.3,
  up: 0.02,
  chest: [0, 0.1, 0] as Vec3,
  eyes: [0, 0.075, 0.085] as Vec3,
  // Where it comes from: low at the side, near the hip (it is always with the engram, never picked up anywhere).
  from: { ahead: 0.12, down: 0.42, side: -0.12 },
  grip: { side: 0.106, bottom: 0.042, behind: 0.012 },
  tap: { every: 0.62, depth: 0.014, reach: 0.055 },
  typing: { every: 0.24 },
  swipe: { every: 3.4, span: 0.6, run: 0.05, ease: 0.12 },
  gaze: 0.8,
  reach: 0.4,
  arc: 0.12,
  // Above this share of the take-out the hands are on the tablet and it is fully there.
  shown: 0.35,
  // The night glow sits between the eyes and the screen, so its wash covers the face and the hands on the tablet.
  face: { ahead: 0.45 },
};

export type Hold = {
  /// How far the tablet is out: 0 at the side (gone), 1 in both hands.
  k: number;
  /// Seconds since the tool on the screen came up (the taps and swipes run from here).
  t: number;
  /// The screen's state index (fx/props/tablet.ts `screenState`).
  screen: number;
  typing: boolean;
  /// Held over a paused play (the `tablet` move), whose resting hands take hold and let go with the take-out; at a
  /// seat (the `tablet_seat.*` moves) the seat's own getting up hands the arms over, so the hands hold in full.
  held?: boolean;
};

const v = (p: THREE.Vector3): Vec3 => [p.x, p.y, p.z];

/// The tablet's place in the root frame of a pose: its centre, its axes (right, out of the screen, towards its bottom
/// edge) and the eyes that read it.
export function tabletFrame(base: Frame): { c: THREE.Vector3; right: THREE.Vector3; normal: THREE.Vector3; bottom: THREE.Vector3; eyes: THREE.Vector3; chest: THREE.Vector3; up: THREE.Vector3; fwd: THREE.Vector3; left: THREE.Vector3 } {
  const sk = fk(base.body);
  const m = sk.chest;
  const left = new THREE.Vector3().setFromMatrixColumn(m, 0).normalize();
  const up = new THREE.Vector3().setFromMatrixColumn(m, 1).normalize();
  const fwd = new THREE.Vector3().setFromMatrixColumn(m, 2).normalize();
  const chest = jointPoint(sk, "chest", HOLD.chest);
  const eyes = jointPoint(sk, "head", HOLD.eyes);
  const c = chest.clone().addScaledVector(fwd, HOLD.ahead).addScaledVector(up, HOLD.up);
  // Within both arms' reach, whatever the pose (a kneeling lean carries the chest's front low and far).
  const mid = jointPoint(sk, "upperArm.L").add(jointPoint(sk, "upperArm.R")).multiplyScalar(0.5);
  const far = c.distanceTo(mid);
  if (far > HOLD.reach) c.copy(mid).addScaledVector(c.clone().sub(mid).normalize(), HOLD.reach);
  const normal = eyes.clone().sub(c).normalize();
  const right = left.clone().negate();
  right.addScaledVector(normal, -right.dot(normal)).normalize();
  const bottom = new THREE.Vector3().crossVectors(right, normal).normalize();
  return { c, right, normal, bottom, eyes, chest, up, fwd, left };
}

/// The tablet's rotation as a held prop takes it (an Euler in YXZ, its yaw less the frame's heading).
function heldRot(heading: number, right: THREE.Vector3, normal: THREE.Vector3, bottom: THREE.Vector3): Vec3 {
  const c = Math.cos(heading);
  const s = Math.sin(heading);
  const w = (p: THREE.Vector3) => new THREE.Vector3(p.x * c + p.z * s, p.y, -p.x * s + p.z * c);
  const basis = new THREE.Matrix4().makeBasis(w(right), w(normal), w(bottom));
  const e = new THREE.Euler().setFromQuaternion(new THREE.Quaternion().setFromRotationMatrix(basis), "YXZ");
  return [e.x, e.y - heading, e.z];
}

// A tap's press, `every` seconds apart: a smooth bump over the first half of each period, flat between (its slope is
// zero where it starts and ends, so the thumb never starts or stops moving at once).
function pulse(t: number, every: number): number {
  const q = (t % every) / every;
  return q < 0.5 ? Math.sin(q * 2 * Math.PI) ** 2 : 0;
}

/// The base pose with the tablet in both hands, `h.k` of the way out.
export function holdTablet(base: Frame, h: Hold): Frame {
  const k = smooth(Math.min(1, Math.max(0, h.k)));
  if (k <= 0) return base;
  const f: Frame = { ...base, hands: { ...base.hands }, held: [...base.held], marks: [...base.marks] };
  const T = tabletFrame(base);
  const low = T.chest.clone().addScaledVector(T.fwd, HOLD.from.ahead).addScaledVector(T.up, -HOLD.from.down).addScaledVector(T.left, HOLD.from.side);
  const c = low.clone().lerp(T.c, k);
  const y = liftOf(base);
  const world = (p: THREE.Vector3, lifted = false): Vec3 => {
    const w = toWorld(base, v(p));
    return [w[0], w[1] + (lifted ? y : 0), w[2]];
  };
  // The hands: on the tablet's side edges, a little behind the screen, the right thumb tapping now and then.
  const tapEvery = h.typing ? HOLD.typing.every : HOLD.tap.every;
  const tap = pulse(h.t, tapEvery) * (h.typing ? 1 : bumpEvery(h.t, 2.2, 0.9));
  const swipe = h.typing ? 0 : swipeAt(h.t);
  // How far the thumb is in on the screen: a tap or a swipe's touch, both eased in and out (a swipe that touched at
  // once and let go at once popped the right arm on every swipe), joined softly where they overlap.
  const touch = 1 - (1 - tap) * (1 - (h.typing ? 0 : swipeTouch(h.t)));
  const reach = HOLD.tap.reach * touch;
  const rest = restHands(base);
  for (const side of ["L", "R"] as const) {
    const s = side === "L" ? -1 : 1;
    const grip = c
      .clone()
      .addScaledVector(T.right, s * HOLD.grip.side)
      .addScaledVector(T.bottom, HOLD.grip.bottom)
      .addScaledVector(T.normal, -HOLD.grip.behind);
    if (side === "R") {
      // The thumb's taps and swipes, only once the tablet is fully out (eased in, so the hand never jumps to them).
      const w = smooth(Math.min(1, Math.max(0, (k - 0.85) / 0.15)));
      grip.addScaledVector(T.right, w * (-reach + swipe * HOLD.swipe.run * touch)).addScaledVector(T.normal, w * (HOLD.grip.behind + HOLD.tap.depth * (1 - tap)) * touch);
    }
    // From where the hand is in the paused pose (its own target, or where it hangs), so nothing jumps.
    const was = base.hands[side]?.w ? base.hands[side] : rest[side];
    // Over the whole take-out, so a hand that comes a long way (from behind the head) never hurries.
    const into = k;
    // On an outward arc, so a hand coming from behind the head (lying on the lawn) passes beside it, not through it.
    // Up past the body and a little out to the arm's side, close in (a table's edge in front stays clear).
    const arc = world(T.left.clone().multiplyScalar(-s * HOLD.arc * 0.6).addScaledVector(T.up, HOLD.arc).addScaledVector(T.fwd, -HOLD.arc * 0.3), false);
    const at0 = new THREE.Vector3(...was!.p).lerp(new THREE.Vector3(...world(grip)), into);
    const bulge = Math.sin(Math.PI * into);
    const p: Vec3 = [at0.x + (arc[0] - base.x) * bulge, at0.y + arc[1] * bulge, at0.z + (arc[2] - base.y) * bulge];
    const elbow = T.left
      .clone()
      .multiplyScalar(-s * 0.85)
      .addScaledVector(T.fwd, -0.35)
      .addScaledVector(T.up, -0.9);
    // The elbow's pole turns from the paused pose's to the hold's through the outside (never through nothing, which
    // would let the arm flip): the lerp is pushed out to the arm's own side on the way.
    // A resting arm's pole is the pose's own, so the solver takes the arm over as it hangs.
    const from = new THREE.Vector3(...(base.hands[side]?.w ? (was!.elbow ?? ([s < 0 ? 0.45 : -0.45, -1, -0.35] as Vec3)) : ownElbow(base, side)));
    const pole = from.clone().lerp(elbow, into);
    pole.x += -s * 0.9 * Math.sin(Math.PI * into);
    // Over a paused play, a hand takes hold from the weight it had in the pose (nothing for a resting hand) as the
    // tablet comes out and lets go back to it as it goes, so the arm is the pose's own at either end.
    const had = base.hands[side]?.w ?? 0;
    const w = h.held ? had + (1 - had) * into : 1;
    f.hands[side] = { p, w, arm: w, elbow: v(pole) };
  }
  // What a hand still holds stays just where it is (a served glass resting on its counter at the loop's seam): it is
  // placed in the world at that hand's palm, as the screen drew it there, and the hand lets go of it.
  if (f.held.some((x) => x.hand)) {
    const solved = solve(base);
    f.held = f.held.map((x) => {
      if (!x.hand) return x;
      const p = palmWorld(solved, x.hand);
      return { ...x, hand: null, at: [p.x, p.y + (base.floor ? 0 : floorAt(base.x, base.y)), p.z] };
    });
  }
  const shown = Math.min(1, k / HOLD.shown);
  const rot = heldRot(base.heading, T.right, T.normal, T.bottom);
  const at = world(c, true);
  const tablet: Held[] = [
    { kind: "tablet", hand: null, at, rot, opacity: shown },
    { kind: "tablet_screen", hand: null, at, rot, opacity: shown, pose: h.screen },
  ];
  // The screen's light on the face and hands at night (the glow prop fades itself out by day).
  const face = T.eyes.clone().lerp(c, HOLD.face.ahead);
  tablet.push({ kind: "tablet_glow", hand: null, at: world(face, true), rot, opacity: shown * k });
  f.held.push(...tablet);
  // The gaze turns from where the paused pose looked to the screen as the tablet comes out (a jump of its target, even
  // at a small weight, popped the head).
  const screen = world(c);
  const from = base.look;
  f.look = from && from.w > 0 ? { p: [from.p[0] + (screen[0] - from.p[0]) * k, from.p[1] + (screen[1] - from.p[1]) * k, from.p[2] + (screen[2] - from.p[2]) * k], w: from.w + (HOLD.gaze - from.w) * k } : { p: screen, w: HOLD.gaze * k };
  // Awake to read it: a sleeping pose opens its eyes and its sleep marks go.
  if (f.lids !== undefined) f.lids = f.lids * (1 - k);
  f.marks = f.marks.filter((m) => m.kind !== "zzz" && m.kind !== "doze");
  return f;
}

function bumpEvery(t: number, every: number, span: number): number {
  const q = t % every;
  return q < span ? Math.sin((q / span) * Math.PI) ** 2 : 0;
}

/// A swipe now and then across the screen: 0 when none, else how far through it the thumb is (0..1).
export function swipeAt(t: number): number {
  const q = t % HOLD.swipe.every;
  return q < HOLD.swipe.span ? smooth(q / HOLD.swipe.span) : 0;
}

/// How far the thumb is down on the screen through a swipe (0..1): it touches over the swipe's first `HOLD.swipe.ease`
/// seconds and lifts over its last, so the run across the screen starts and ends on the glass, never in a frame.
export function swipeTouch(t: number): number {
  const q = t % HOLD.swipe.every;
  const S = HOLD.swipe;
  if (q >= S.span) return 0;
  return smooth(Math.min(1, q / S.ease)) * smooth(Math.min(1, (S.span - q) / S.ease));
}
