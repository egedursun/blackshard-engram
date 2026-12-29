import { restoranDrinkMove, restoranMealMove } from "../../src/anim/kits/kafe/guest";
import { DRINKS, MEALS } from "../kafe/orders";

// The restaurant serves the café's menus on the café's moves: one order per way of eating and per drinking vessel.
export { DRINKS, MEALS };
export const RESTORAN_ORDERS = [...MEALS.map(restoranMealMove), ...DRINKS.map(restoranDrinkMove)];
