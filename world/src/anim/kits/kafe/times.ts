import { BEVERAGES, type Poured } from "../../../items/beverages";
import { SERVED, type Meal } from "../../../items/meals";
import type { AnyOrder, Order } from "./order";
import { tableTimes } from "../barsokak/times";
import { drinkOfBar } from "../barsokak/plan";
import { KAFE_DRINK, KAFE_EAT, SERVE, servedOf } from "./plan";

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

// What the kitchen makes an order with. A bar order is made by the bartender, never in a kitchen.
export function prepKind(o: Order): PrepKind {
  return o.kind === "meal" ? cookingOf(o.meal) : stationOf(o.drink);
}

// Seconds from the start of the preparation until the order stands on the pass, whatever spot it goes to.
export function prepSeconds(k: PrepKind): number {
  const P = PREP;
  const core = P.walk + P.take + P.walk + P.set + (k === "pan" || k === "pot" ? P.cook.stir + P.cook.plate : P.operate[k as Station]) + P.pick;
  return core + P.carry + P.step + P.put;
}

// The whole served visit for an order, from the moment the guest begins to sit. `reach` is the place's longest rail
// (the café's SERVE.reach, the restaurant's own): every order there arrives that long after it is taken off the pass.
export type Times = { prep: number; ready: number; arrive: number; set: number; handed: number; enter: number };

export function timesOf(o: AnyOrder, reach: number = SERVE.reach): Times {
  if (o.kind === "bar") return tableTimes(o.drink, reach);
  const prep = SERVE.sit;
  const ready = prep + prepSeconds(prepKind(o));
  const arrive = ready + SERVE.load + reach;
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

// The meal or the drink of a served move, at the café or the restaurant.
export function mealOfKafe(move: string | null | undefined): Meal | undefined {
  const v = servedOf(move);
  return v && move!.startsWith(v.eat) ? SERVED.find((m) => `${v.eat}${m.id}` === move) : undefined;
}

export function drinkOfKafe(move: string | null | undefined): Poured | undefined {
  const v = servedOf(move);
  return v && move!.startsWith(v.drink) ? BEVERAGES.find((b) => `${v.drink}${b.id}` === move) : undefined;
}

export function orderOf(move: string | null | undefined): AnyOrder | null {
  const meal = mealOfKafe(move);
  if (meal) return { kind: "meal", meal };
  const drink = drinkOfKafe(move);
  if (drink) return { kind: "drink", drink };
  const bar = drinkOfBar(move);
  return bar ? { kind: "bar", drink: bar } : null;
}

// The served visit of a café or restaurant move (its enter, set and hand-over moments), for the guest, the sounds and
// the tests.
export function timesOfMove(move: string): Times {
  const o = orderOf(move);
  if (!o) throw new Error(`not a café move: ${move}`);
  return timesOf(o, servedOf(move)!.reach);
}
