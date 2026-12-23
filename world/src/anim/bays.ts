import { house } from "../house";
import { forwardOf } from "../layout";
import type { Origin, Spot } from "./kits/types";

export const DOCK_BACK = 0.52;

export const BAYS = house.items.filter((i) => i.item === "robot_bay").map((i) => i.id);

export function dockedAt(s: Spot): Origin {
  const f = forwardOf(s.poseLook);
  return { x: s.pose.x - f.x * DOCK_BACK, y: s.pose.y - f.y * DOCK_BACK, heading: s.poseLook };
}
