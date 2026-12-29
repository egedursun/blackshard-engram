import { SNACKS, type Snack } from "./snacks";

// The beach buffet's menus (owner, 29 Dec), from the house menus. For hunger, the cold buffet's dishes from the house
// meals. For thirst, every cold house beverage. The snack pastime gets the house snack menu without the greenhouse's own
// produce, which is picked from its basket at home and is not kept at the kiosk. The ice cream pastime gets the house
// ice cream. A data module, so the names and phrases (startup) and the buffet's moves (kits chunk) share one list.
export const BEACH_MEAL_IDS = ["sandwich", "club_sandwich", "wrap", "hummus_pita", "greek_salad", "caesar_salad", "poke_bowl", "sushi", "fruit_plate", "cheese_plate"] as readonly string[];

export function beachSnack(s: Snack): boolean {
  return s.menu === "snack" && s.source !== "basket";
}

export const BEACH_SNACKS: Snack[] = SNACKS.filter(beachSnack);
