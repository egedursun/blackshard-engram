import { DRINKS, type Drink } from "../../../items/drinks";

// The bar of Kafe sokak: the guest's seats and moves, and the bartender's fixed beats. No scene or station imports,
// so the guest's moves (kits), the bar's robots (station/barsokak) and the tests share it.
//
// A counter order runs on one clock that starts when the guest begins to mount the stool:
//   0 .. MOUNT                       the guest mounts the stool (the house bar's mount)
//   MOUNT .. READY                   the bartender makes the drink at the station with the house bar's ritual and
//                                    leaves it on the counter at the serve point
//   READY .. ARRIVE                  the bartender picks it up, walks the bar line to the guest (a fixed budget,
//                                    the same for every stool) and steps up to the counter
//   ARRIVE .. ARRIVE + PLACE         leans in and sets the glass down in front of the guest (resting there from
//                                    SET), lets go at HAND and straightens
//   .. ENTER                         the guest takes the glass; then the loop sips (the house bar's sip)
// A high-table order is the same up to the bartender, who sets it on the pass at the counter's west end; the bar's
// waiter robot takes it from there on the café's service timeline (anim/kits/kafe/robot.ts).

export const STREET_BAR = {
  stool: "bar_stool",
  table: "bar_high_table",
  counter: "barsokak_drink.",
  high: "barsokak_table.",
};

export const SEAT_BAR = {
  mount: 2.2,
  show: 0.15,
  settle: 1.4,
  // Where the glass stands in front of the seat: this far forward of the seat and to the guest's right.
  counter: { forward: 0.475, right: 0.12 },
  table: { forward: 0.4, right: 0.12 },
  look: { up: 1.45, period: 8.0, around: 0.3 },
};

export const TENDER = {
  speed: 0.9,
  pick: 1.0,
  // The longest move along the bar line, turns included: every delivery takes this long from the serve point.
  budget: 8.6,
  step: 0.5,
  // How far the bartender steps up from the work line to the counter to set a glass down.
  front: 0.22,
  place: 1.8,
  set: 0.9,
  hand: 1.2,
  lean: 0.42,
  carry: { side: -0.18, up: 1.04, out: 0.3 },
  clear: { wait: 1.0, pick: 1.4, sink: 1.2 },
};

// The waiter's longest rail from the pass, in seconds at the café's walking pace.
export const BAR_REACH = 9.0;

export function counterMove(d: Pick<Drink, "id">): string {
  return `${STREET_BAR.counter}${d.id}`;
}

export function tableMove(d: Pick<Drink, "id">): string {
  return `${STREET_BAR.high}${d.id}`;
}

export function barSeatMove(move: string | null | undefined): boolean {
  return !!move && (move.startsWith(STREET_BAR.counter) || move.startsWith(STREET_BAR.high));
}

export function drinkOfBar(move: string | null | undefined): Drink | undefined {
  if (!move) return undefined;
  return DRINKS.find((d) => counterMove(d) === move || tableMove(d) === move);
}

export function atCounter(move: string | null | undefined): boolean {
  return !!move && move.startsWith(STREET_BAR.counter);
}
