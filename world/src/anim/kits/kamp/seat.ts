import type { Vec3 } from "../../../character/pose";
import { forwardOf, rightOf, type Point } from "../../../layout";
import type { Frame } from "../../frame";
import { smooth } from "../../sequence";
import { body, clamp01, plantedStep, SIT, sitPhase, standing, type Seat } from "../kit";
import { pivot } from "../salon/common";
import type { Spot } from "../types";
import { D, mix3 } from "./geo";

// Sitting in a camp chair and getting up again. The two chairs at the fire stand close to it, with their stands at
// their sides (scripts/venues/kamp.mjs); the two at the north corners have theirs in front. From a side stand the
// engram turns to face the way the chair faces, steps forward past the chair's front corner into the narrow space
// between chair and fire, side-steps in front of the seat and sits down; from a front stand it steps back to the seat
// and sits. Getting up plays the same frames backwards, so the feet never slide. A sit lasts `SEAT.sit` in every
// chair (the shorter approach waits at the start).

export const SEAT = { sit: 3.2, corner: 0.24, ahead: SIT.front };

export function seatOf(chair: Spot): Seat {
  return { x: chair.pose.x, y: chair.pose.y, heading: chair.poseLook, height: D.chair.seat };
}

// The point in front of the seat where sitting down starts (as kit.sitPhase stands there).
function preOf(chair: Spot): Point {
  const f = forwardOf(chair.poseLook);
  return { x: chair.pose.x + f.x * SEAT.ahead, y: chair.pose.y + f.y * SEAT.ahead };
}

// Whether the chair's stand is at its side (more across than ahead of the seat).
export function sideStand(chair: Spot): boolean {
  const f = forwardOf(chair.poseLook);
  const dx = chair.stand.x - chair.pose.x;
  const dy = chair.stand.y - chair.pose.y;
  return Math.abs(dx * f.x + dy * f.y) < Math.abs(dx * f.y - dy * f.x);
}

// The corner point beside the space in front of the seat, on the stand's side.
function cornerOf(chair: Spot): Point {
  const pre = preOf(chair);
  const r = rightOf(chair.poseLook);
  const side = (chair.stand.x - chair.pose.x) * r.x + (chair.stand.y - chair.pose.y) * r.y > 0 ? 1 : -1;
  const reach = D.chair.width / 2 + SEAT.corner;
  return { x: pre.x + r.x * reach * side, y: pre.y + r.y * reach * side };
}

// The body at `k` of sitting down (0 standing at the stand, facing the chair; 1 seated).
export function chairSit(chair: Spot, k: number, t: number): Frame {
  const seat = seatOf(chair);
  const q = clamp01(k);
  const at = (p: Point, heading: number) => standing(p.x, p.y, heading, t);
  const pre = preOf(chair);
  const start = at(chair.stand, chair.look);
  const ready = at(pre, seat.heading);
  const lower = (kk: number) => sitPhase(ready, seat, SIT.turnEnd + (1 - SIT.turnEnd) * kk, t, true);
  if (sideStand(chair)) {
    const corner = cornerOf(chair);
    if (q < 0.18) return pivot(at(chair.stand, chair.look), chair.look, seat.heading, q / 0.18);
    if (q < 0.34) return plantedStep(at(chair.stand, seat.heading), at(corner, seat.heading), (q - 0.18) / 0.16);
    if (q < 0.5) return plantedStep(at(corner, seat.heading), ready, (q - 0.34) / 0.16);
    return lower((q - 0.5) / 0.5);
  }
  if (q < 0.2) return start;
  if (q < 0.5) {
    // Turning round while stepping back to the seat: the step plants the feet, the pivot keeps the turn's heading.
    const f = pivot(at(chair.stand, chair.look), chair.look, seat.heading, (q - 0.2) / 0.3);
    const s = plantedStep({ ...f, heading: seat.heading }, ready, (q - 0.2) / 0.3);
    s.heading = f.heading;
    return s;
  }
  return lower((q - 0.5) / 0.5);
}

export function seated(chair: Spot, t: number): Frame {
  return chairSit(chair, 1, t);
}

// The right hand's rest on the lap, the drink or the plate held there.
export function lapRight(f: Frame, right: number, fwd: number, up: number): Vec3 {
  return body(f, [-right, D.chair.seat + up, fwd]);
}

// The free left hand while sitting down or getting up: in front of the thigh, inside the chair's arms, to the lap.
export function lapLeft(f: Frame, k: number): Vec3 {
  const from: Vec3 = [0.2, 0.86, 0.12];
  const to: Vec3 = [0.14, D.chair.seat + 0.16, 0.27];
  return body(f, mix3(from, to, k));
}

// How far into the sit the body has come down onto the seat (0 still standing, 1 seated): the hands follow it.
export function lowered(k: number): number {
  return smooth(clamp01((k - 0.5) / 0.5));
}
