import type { Vec3 } from "../../../character/pose";
import { SEAT_HEIGHT } from "../../../items/furniture";
import { TABLE_H } from "../../../items/salon";
import { dirToWorld } from "../../frame";
import { add3 } from "../kit";
import { chairPlan, type ChairPlan } from "../seat";
import { tablePlate } from "../salon/multistop";
import type { Spot } from "../types";

// Where the guest sits and where the order lands. The plate is exactly where the house dining table puts it
// (tablePlate), so the house eating moves fit unchanged; the drink stands to the guest's right, on the side the
// service robot comes from.
export const KAFE_SEAT = {
  cup: [-0.2, 0, -0.1] as Vec3,
  serve: 0.5,
};

const plans = new Map<string, ChairPlan>();

export function kafePlan(s: Spot): ChairPlan {
  const hit = plans.get(s.id);
  if (hit) return hit;
  const p = chairPlan(s, 0, SEAT_HEIGHT);
  plans.set(s.id, p);
  return p;
}

export function platePoint(s: Spot): Vec3 {
  return tablePlate(kafePlan(s));
}

export function cupBase(s: Spot): Vec3 {
  return cupAt(kafePlan(s));
}

export function cupAt(p: ChairPlan): Vec3 {
  const plate = tablePlate(p);
  const at = add3(plate, dirToWorld(p.work.heading, KAFE_SEAT.cup));
  return [at[0], TABLE_H, at[2]];
}

export function guestHeading(s: Spot): number {
  return kafePlan(s).work.heading;
}

// The serve spot: beside the table on the guest's right, facing the table.
export function serveSpot(s: Spot): { x: number; y: number; heading: number } {
  const plate = platePoint(s);
  const r = dirToWorld(guestHeading(s), [-1, 0, 0]);
  const x = s.lookAt.x + r[0] * KAFE_SEAT.serve;
  const y = s.lookAt.y + r[2] * KAFE_SEAT.serve;
  return { x, y, heading: Math.atan2(plate[0] - x, plate[2] - y) };
}
