import type { Frame } from "../../frame";
import { nudge } from "../../stance";
import { kneelTo } from "../salon/common";

// Down on one knee and leaning out over it to reach something low ahead (k 0..1): the house's kneel with the hips
// and the back bent forward from it, so the shoulders come down and out over the hand's target.
export function kneelReach(f: Frame, k: number, lean = 1): Frame {
  kneelTo(f, k);
  nudge(f.body, "hips", 0.42 * k * lean);
  nudge(f.body, "spine", 0.3 * k * lean);
  nudge(f.body, "chest", 0.12 * k * lean);
  nudge(f.body, "head", -0.22 * k * lean);
  return f;
}
