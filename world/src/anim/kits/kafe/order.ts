import type { Vec3 } from "../../../character/pose";
import { fillKind, vesselOrigin } from "../../../fx/props/beverages";
import type { Poured } from "../../../items/beverages";
import type { Meal } from "../../../items/meals";
import type { Frame, Held } from "../../frame";
import { offsetBy } from "../drinks/plan";
import { mealStyle } from "../salon/meals";

export type Order = { kind: "meal"; meal: Meal } | { kind: "drink"; drink: Poured };

// The order as held props standing (or held) with its base at `base`, turned to the world yaw `yaw`, for a body
// facing `heading` (held props turn relative to the body that draws them). `fill` is a drink's level, 0..1.
export function itemHeld(o: Order, base: Vec3, yaw: number, heading: number, fill = 1, opacity = 1): Held[] {
  if (o.kind === "meal")
    return mealStyle(o.meal)
      .whole({ heading: yaw } as Frame, base, opacity, 1)
      .map((h) => ({ ...h, rot: h.rot ? ([h.rot[0], h.rot[1] + yaw - heading, h.rot[2]] as Vec3) : ([0, yaw - heading, 0] as Vec3) }));
  const grip = offsetBy(base, vesselOrigin(o.drink.vessel), yaw);
  return [{ kind: fillKind(o.drink.id, fill), hand: null, opacity, at: grip, rot: [0, yaw - heading, 0] }];
}
