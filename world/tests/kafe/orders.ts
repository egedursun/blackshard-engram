import { kafeDrinkMove, kafeMealMove } from "../../src/anim/kits/kafe/guest";
import { BEVERAGES, VESSELS } from "../../src/items/beverages";
import { SERVED } from "../../src/items/meals";
import { lookOf } from "../../src/fx/props/meals";

// One order per way of eating (utensil and vessel) and one per drinking vessel: every hand and prop path the café
// moves can take, without sweeping all 181 orders at all 18 tables.
export const MEALS = [...new Map(SERVED.map((m) => [`${m.utensil}:${lookOf(m.id).vessel}`, m])).values()];
export const DRINKS = VESSELS.map((v) => BEVERAGES.find((b) => b.vessel === v)!).filter(Boolean);
export const ORDER_MOVES = [...MEALS.map(kafeMealMove), ...DRINKS.map(kafeDrinkMove)];
