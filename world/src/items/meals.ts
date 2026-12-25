import catalog from "../protocol/meals.json";

export type Course = "breakfast" | "main" | "dessert";

export type Family = "plate" | "bowl" | "board" | "basket" | "pot";

export type Utensil = "knife_fork" | "spoon" | "chopsticks" | "hands";

export type Meal = { id: string; tr: string; en: string; course: Course; family: Family; utensil: Utensil; routed: string | null };

export const FAMILIES = catalog.families as Family[];

export const UTENSILS = catalog.utensils as Utensil[];

export const MEALS = catalog.meals as Meal[];

export const SERVED = MEALS.filter((m) => !m.routed);

export const MEAL_MOVE = "eat.";

export function mealMove(m: Pick<Meal, "id">): string {
  return `${MEAL_MOVE}${m.id}`;
}

export function mealOf(id: string): Meal | undefined {
  return MEALS.find((m) => m.id === id);
}

export function mealOfMove(move: string | null | undefined): Meal | undefined {
  if (!move?.startsWith(MEAL_MOVE)) return undefined;
  return SERVED.find((m) => mealMove(m) === move);
}
