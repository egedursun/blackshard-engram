import type { Drink } from "../../../items/drinks";
import { prepSeconds } from "../bar/moves";
import { SERVE } from "../kafe/plan";
import { BAR_REACH, SEAT_BAR, TENDER, atCounter, drinkOfBar } from "./plan";

// The served visit of a bar order, from the moment the guest begins to mount the stool. The preparation is the house
// bar's ritual for the drink, so a drink takes as long here as at home and every stool waits the same.
export type BarTimes = { prep: number; ready: number; arrive: number; set: number; handed: number; enter: number };

// When the bartender starts to set the glass down (at the stool, or on the pass for a high table).
export function tenderArrive(d: Drink): number {
  return SEAT_BAR.mount + prepSeconds(d) + TENDER.pick + TENDER.budget + TENDER.step;
}

export function stoolTimes(d: Drink): BarTimes {
  const prep = SEAT_BAR.mount;
  const ready = prep + prepSeconds(d);
  const arrive = tenderArrive(d);
  return { prep, ready, arrive, set: arrive + TENDER.set, handed: arrive + TENDER.hand, enter: arrive + TENDER.place + SEAT_BAR.settle };
}

// A high-table order: the glass stands on the pass once the bartender has let go and straightened; the waiter takes it
// on the café's service timeline and arrives `reach` after it is taken.
export function tableTimes(d: Drink, reach: number = BAR_REACH): BarTimes {
  const prep = SEAT_BAR.mount;
  const ready = tenderArrive(d) + TENDER.place;
  const arrive = ready + SERVE.load + reach;
  return { prep, ready, arrive, set: arrive + SERVE.set, handed: arrive + SERVE.hand, enter: arrive + SERVE.place + SEAT_BAR.settle };
}

export function barTimesOfMove(move: string): BarTimes {
  const d = drinkOfBar(move);
  if (!d) throw new Error(`not a bar seat move: ${move}`);
  return atCounter(move) ? stoolTimes(d) : tableTimes(d);
}
