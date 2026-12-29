import { BEVERAGES, type Poured } from "../../../items/beverages";
import { SERVED, type Meal } from "../../../items/meals";
import type { Order } from "./order";
import { KAFE_DRINK, KAFE_EAT, SERVE } from "./plan";

// What each order needs in the kitchen and how long the whole served visit takes. Kept apart from the robots'
// frames so the guest's moves and the robots read the same times.

export type Station = "machine" | "fountain" | "kettle" | "blender";
export type Cooking = "pan" | "pot";
export type PrepKind = Station | Cooking;

// The beats of a preparation, in seconds. Walking between the shelf, the equipment and the pass uses fixed
// budgets, so every preparation of the same kind takes exactly the same time wherever the order goes.
export const PREP = { walk: 3.0, take: 1.4, set: 0.8, pick: 0.8, carry: 9.4, step: 0.5, put: 1.4, operate: { machine: 4.6, fountain: 3.8, kettle: 5.2, blender: 6.4 } as Record<Station, number>, cook: { stir: 3.2, plate: 3.6 } };

export function stationOf(b: Poured): Station {
  switch (b.prep) {
    case "teapot":
    case "mate":
      return "kettle";
    case "blender":
    case "shaker":
    case "frappe":
    case "pearls":
      return "blender";
    case "shot":
    case "long":
    case "drip":
    case "milk":
    case "iced":
    case "cold_brew":
    case "chai":
    case "matcha":
    case "cocoa":
    case "warm":
      return "machine";
    default:
      return "fountain";
  }
}

// Soups, stews and bowls come out of the pot; plates, boards and baskets out of the pan.
export function cookingOf(m: Pick<Meal, "family">): Cooking {
  return m.family === "bowl" || m.family === "pot" ? "pot" : "pan";
}

export function prepKind(o: Order): PrepKind {
  return o.kind === "meal" ? cookingOf(o.meal) : stationOf(o.drink);
}

// Seconds from the start of the preparation until the order stands on the pass, whatever spot it goes to.
export function prepSeconds(k: PrepKind): number {
  const P = PREP;
  const core = P.walk + P.take + P.walk + P.set + (k === "pan" || k === "pot" ? P.cook.stir + P.cook.plate : P.operate[k as Station]) + P.pick;
  return core + P.carry + P.step + P.put;
}

// The whole served visit for an order, from the moment the guest begins to sit.
export type Times = { prep: number; ready: number; arrive: number; set: number; handed: number; enter: number };

export function timesOf(o: Order): Times {
  const prep = SERVE.sit;
  const ready = prep + prepSeconds(prepKind(o));
  const arrive = ready + SERVE.load + SERVE.reach;
  // The service robot picks the order up at `arrive - walk - load`, never before it is on the pass.
  const set = arrive + SERVE.set;
  const handed = arrive + SERVE.hand;
  return { prep, ready, arrive, set, handed, enter: arrive + SERVE.place + SERVE.settle };
}

export function kafeMealMove(m: Pick<Meal, "id">): string {
  return `${KAFE_EAT}${m.id}`;
}

export function kafeDrinkMove(b: Pick<Poured, "id">): string {
  return `${KAFE_DRINK}${b.id}`;
}

export function mealOfKafe(move: string | null | undefined): Meal | undefined {
  return move?.startsWith(KAFE_EAT) ? SERVED.find((m) => kafeMealMove(m) === move) : undefined;
}

export function drinkOfKafe(move: string | null | undefined): Poured | undefined {
  return move?.startsWith(KAFE_DRINK) ? BEVERAGES.find((b) => kafeDrinkMove(b) === move) : undefined;
}

export function orderOf(move: string | null | undefined): Order | null {
  const meal = mealOfKafe(move);
  if (meal) return { kind: "meal", meal };
  const drink = drinkOfKafe(move);
  return drink ? { kind: "drink", drink } : null;
}

// The served visit of a café move (its enter, set and hand-over moments), for the guest, the sounds and the tests.
export function timesOfMove(move: string): Times {
  const o = orderOf(move);
  if (!o) throw new Error(`not a café move: ${move}`);
  return timesOf(o);
}
