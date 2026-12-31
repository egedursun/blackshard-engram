// Arms a move takes over or lets go of (the tablet, the sandcastle's pail): a resting arm taken over by a reach, and a
// reach letting go back to a resting arm, start and end on the arm as the pose holds it. In the moves' lazy chunk;
// frame.ts's solver and blend are unchanged.
import type { Vec3 } from "../../character/pose";
import { ELBOW_BACK, ELBOW_DOWN, ELBOW_OUT, restHands, type Frame } from "../frame";
import { fk, jointPoint, palmPoint, type Side } from "../ik";

// The elbow pole of the pose's own arm (root space, as a hand's `elbow`): the way its elbow stands off the line from
// the shoulder to the palm, at the default pole's length. The solver turns an upper arm about that line to its pole
// even at the hand's rest point, so a reach that takes over a resting arm starts from this one, and the arm starts
// as the pose holds it (the default pole turned a hanging upper arm 41° about its axis in one frame).
export function ownElbow(f: Frame, side: Side): Vec3 {
  const sk = fk(f.body);
  const shoulder = jointPoint(sk, `upperArm.${side}`);
  const axis = palmPoint(sk, side).sub(shoulder).normalize();
  const off = jointPoint(sk, `forearm.${side}`).sub(shoulder);
  off.addScaledVector(axis, -off.dot(axis));
  const d: Vec3 = [side === "L" ? ELBOW_OUT : -ELBOW_OUT, -ELBOW_DOWN, -ELBOW_BACK];
  if (off.lengthSq() < 1e-10) return d;
  off.setLength(Math.hypot(d[0], d[1], d[2]));
  return [off.x, off.y, off.z];
}

// `f` with each hand it does not use resting where the pose holds it (weight 0, the pose's own elbow pole): a frame a
// reaching frame blends into, so the blend takes the arm back to the pose's own instead of to the default pole, and
// the hand lets go there with the arm as the pose holds it.
export function resting(f: Frame): Frame {
  const rest = restHands(f);
  const hands = { ...f.hands };
  for (const side of ["L", "R"] as const) if (!hands[side]) hands[side] = { ...rest[side], arm: 0, elbow: ownElbow(f, side) };
  return { ...f, hands };
}

// A hand's elbow pole eased from the pose's own (at weight 0) to the one the move wants (at weight 1): a hand that
// appears or lets go at weight 0 leaves the upper arm where the pose holds it.
export function easedElbow(f: Frame, side: Side, want: Vec3, k: number): Vec3 {
  const own = ownElbow(f, side);
  return [own[0] + (want[0] - own[0]) * k, own[1] + (want[1] - own[1]) * k, own[2] + (want[2] - own[2]) * k];
}
