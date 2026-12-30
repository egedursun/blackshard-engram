import type { Vec3 } from "../../../character/pose";
import { fillKind, vesselOrigin } from "../../../fx/props/beverages";
import type { Poured } from "../../../items/beverages";
import type { Meal } from "../../../items/meals";
import type { Drink } from "../../../items/drinks";
import { drinkKind } from "../../../fx/props/bar";
import type { Frame, Held } from "../../frame";
import { offsetBy } from "../drinks/plan";
import { mealStyle } from "../salon/meals";

// A drink's `left`: how much the guest left in it, once the guest has gone.
export type Order = { kind: "meal"; meal: Meal } | { kind: "drink"; drink: Poured; left?: number };

// A bar order is a house bar drink in its bar glass, brought to a high table by the bar's waiter; `left` is how much
// the guest left in it, once the guest has gone. The service robots carry either.
export type BarOrder = { kind: "bar"; drink: Drink; left?: number };
export type AnyOrder = Order | BarOrder;

// The order as held props standing (or held) with its base at `base`, turned to the world yaw `yaw`, for a body
// facing `heading` (held props turn relative to the body that draws them). `fill` is a drink's level, 0..1.
export function itemHeld(o: AnyOrder, base: Vec3, yaw: number, heading: number, fill = 1, opacity = 1): Held[] {
  if (o.kind === "bar") return [{ kind: drinkKind(o.drink, o.left ?? fill), hand: null, opacity, at: base, rot: [0, yaw - heading, 0] }];
  if (o.kind === "meal")
    return mealStyle(o.meal)
      .whole({ heading: yaw } as Frame, base, opacity, 1)
      .map((h) => ({ ...h, rot: h.rot ? ([h.rot[0], h.rot[1] + yaw - heading, h.rot[2]] as Vec3) : ([0, yaw - heading, 0] as Vec3) }));
  const grip = offsetBy(base, vesselOrigin(o.drink.vessel), yaw);
  return [{ kind: fillKind(o.drink.id, o.left ?? fill), hand: null, opacity, at: grip, rot: [0, yaw - heading, 0] }];
}
