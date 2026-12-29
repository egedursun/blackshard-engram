import { COLD, type Poured } from "../../../items/beverages";
import { MEALS, type Meal } from "../../../items/meals";
import { SNACKS, coverOf, type Snack } from "../../../items/snacks";
import { STAGE_WALK_MMS, walkMs, type WalkSpec } from "../../paced";
import type { LegTime } from "../types";
import { PREP, stationOf, type Station } from "../kafe/times";

// The beach buffet's timeline, shared by the engram's lounger orders (buffet.ts, buffet-guest.ts), the kiosk robot
// (buffet-robot.ts, drawn by station/plaj/buffet.ts) and the tests. No scene or station imports, so both lazy chunks
// can use it.
//
// An order runs on one clock that starts when the engram stands at the counter's stand (the server walked it there:
// the move's first stop):
//   0 .. START               the engram steps up to the counter and orders
//   START .. READY           the robot makes the order behind the counter and sets it on the counter's middle
//   READY .. LEAVE           the engram takes it (its hand closes at GRAB), steps back and turns to its way
//   LEAVE .. + walk(v)       it walks to its lounger at its own pace and sits on the lounger's side; the quiet pause
//                            that takes up whatever the walk did not use (the walk's budget is the longest way to any
//                            lounger) is spent sitting, before the meal, the glass or the snack is made ready
// The exit undoes it: the order back to the carrying hold, the same pause, up, back to the counter, the empties set
// on the counter's middle. The robot then takes them into its dish bin (after the move: buffet-robot.ts clearFrame).

export const PLAJ_EAT = "plaj_eat.";
export const PLAJ_DRINK = "plaj_drink.";
export const PLAJ_SNACK = "plaj_snack.";
// Ice cream is its own pastime in the house (it fills no need), so at the beach too: one move, the house ice cream
// scooped into a bowl and eaten with a spoon.
export const PLAJ_ICE = "plaj_ice_cream";
export const COUNTER_ITEM = "plaj_buffet";
export const LOUNGER_ITEM = "plaj_lounger";

// The house meals the buffet serves for hunger (owner, 29 Dec): the cold buffet's dishes. Thirst: every cold house
// beverage. The snack pastime: the house snack menu. The ice cream pastime: the house ice cream.
export const BEACH_MEAL_IDS = ["sandwich", "club_sandwich", "wrap", "hummus_pita", "greek_salad", "caesar_salad", "poke_bowl", "sushi", "fruit_plate", "cheese_plate"];

export const BEACH_MEALS: Meal[] = BEACH_MEAL_IDS.map((id) => {
  const m = MEALS.find((x) => x.id === id);
  if (!m) throw new Error(`no house meal ${id}`);
  return m;
});

export const BEACH_DRINKS: Poured[] = COLD;

// The house snack menu, less the greenhouse's own produce (picked from its basket at home, not kept at the kiosk).
export const BEACH_SNACKS: Snack[] = SNACKS.filter((s) => s.menu === "snack" && s.source !== "basket");

export const ICE_CREAM: Meal = (() => {
  const m = MEALS.find((x) => x.id === "ice_cream");
  if (!m) throw new Error("no house ice cream");
  return m;
})();

export type PlajOrder = { kind: "meal"; meal: Meal } | { kind: "ice"; meal: Meal } | { kind: "drink"; drink: Poured } | { kind: "snack"; snack: Snack };

export function plajMove(o: PlajOrder): string {
  if (o.kind === "ice") return PLAJ_ICE;
  return o.kind === "meal" ? `${PLAJ_EAT}${o.meal.id}` : o.kind === "drink" ? `${PLAJ_DRINK}${o.drink.id}` : `${PLAJ_SNACK}${o.snack.id}`;
}

// A meal or the ice cream: eaten from its dish on the lap with the house meal's utensil.
export function dished(o: PlajOrder): o is Extract<PlajOrder, { kind: "meal" | "ice" }> {
  return o.kind === "meal" || o.kind === "ice";
}

export const BEACH_ORDERS: PlajOrder[] = [
  ...BEACH_MEALS.map((meal) => ({ kind: "meal" as const, meal })),
  { kind: "ice", meal: ICE_CREAM },
  ...BEACH_DRINKS.map((drink) => ({ kind: "drink" as const, drink })),
  ...BEACH_SNACKS.map((snack) => ({ kind: "snack" as const, snack })),
];

const BY_MOVE = new Map(BEACH_ORDERS.map((o) => [plajMove(o), o]));

export function plajOrderOf(move: string | null | undefined): PlajOrder | null {
  return (move && BY_MOVE.get(move)) || null;
}

export function plajOrderMove(move: string | null | undefined): boolean {
  return plajOrderOf(move) !== null;
}

// The order's own id (the meal, the beverage or the snack).
export function orderId(o: PlajOrder): string {
  return dished(o) ? o.meal.id : o.kind === "drink" ? o.drink.id : o.snack.id;
}

// --- the robot's beats, in seconds ------------------------------------------------------------------------------
// Every move along the back fitting has a fixed budget, so the same order always takes the same time
// (tests/plaj/buffet-kitchen.test.ts holds every walk inside it). The take, set, pick, step and put beats and the
// fountain's and blender's runs are the café kitchen's (kafe/times.ts PREP).
export const ROBOT = {
  // Moves along the fitting: a side-step between neighbouring things (up to the café kitchen's KIT.side), a short
  // walk, a walk between the drinks line, the board and the cabinet, and the longest, from the post to the cabinet's
  // far door.
  near: 1.6,
  short: 1.9,
  mid: 2.6,
  far: 4.4,
  // From the working line to the order's spot on the counter: turned round and walked across, by order.
  carry: { drink: 3.4, meal: 3.4, snack: 5.4 },
  take: PREP.take,
  set: PREP.set,
  pick: 1.2,
  step: PREP.step,
  put: PREP.put,
  // The cold cabinet: a door slid open or shut, a cold tray lifted out or put back, the food turned out of the tray
  // onto the vessel on the board, and a snack taken off its shelf.
  open: 1.6,
  close: 1.6,
  // A cold tray carried between the cabinet and the board: a step back, side-steps along, a step in.
  tray: 2.8,
  trayFar: 4.4,
  lift: 1.8,
  stow: 1.8,
  plate: 3.6,
  // The ice cream well: the lid slid back or forward, the scoop out of its cup, a scoop dug from a tub, turned out
  // into the bowl, the scoop back in its cup.
  lid: 1.3,
  scoop: { take: 0.9, dig: 1.6, serve: 1.8, back: 0.9 },
  // The meal's utensil (fork, spoon or chopsticks) out of the cutlery pot by the board and laid in the dish.
  tool: 3.7,
  grab: 1.2,
  operate: PREP.operate,
  // Back from the counter to the post once the order stands on it.
  home: 2.4,
  // Clearing the counter after the guest has gone: to the counter, take the empties, to the bin, drop them in, home.
  clear: { out: 2.4, take: 1.2, back: 4.4, drop: 1.4, home: 3.4 },
};

export type RobotStep = { id: string; dur: number };

// Which of the cold cabinet's doors a meal's tray is behind: the first six behind the west door, the rest behind the
// east door (station/plaj/buffet.ts draws them, anim/kits/plaj/buffet-robot.ts traySlot places them).
export const WEST_TRAYS = 6;

export function trayDoorOf(id: string): "west" | "east" {
  const i = BEACH_MEAL_IDS.indexOf(id);
  if (i < 0) throw new Error(`no tray for ${id}`);
  return i < WEST_TRAYS ? "west" : "east";
}

export function drinkStation(b: Poured): Exclude<Station, "machine" | "kettle"> {
  const st = stationOf(b);
  if (st !== "fountain" && st !== "blender") throw new Error(`the beach buffet makes no ${st} drink: ${b.id}`);
  return st;
}

export function robotSteps(o: PlajOrder): RobotStep[] {
  const R = ROBOT;
  if (o.kind === "drink")
    return [
      { id: "toShelf", dur: R.mid },
      { id: "take", dur: R.take },
      { id: "toFill", dur: R.near },
      { id: "set", dur: R.set },
      { id: "operate", dur: R.operate[drinkStation(o.drink)] },
      { id: "pick", dur: R.pick },
      { id: "carry", dur: R.carry.drink },
      { id: "step", dur: R.step },
      { id: "put", dur: R.put },
    ];
  if (o.kind === "meal") {
    const east = trayDoorOf(o.meal.id) === "east";
    return [
      { id: "toShelf", dur: R.mid },
      { id: "take", dur: R.take },
      { id: "toBoard", dur: R.near },
      { id: "set", dur: R.set },
      { id: "toCabinet", dur: east ? R.far : R.near },
      { id: "open", dur: R.open },
      { id: "lift", dur: R.lift },
      { id: "trayToBoard", dur: east ? R.trayFar : R.tray },
      { id: "plate", dur: R.plate },
      { id: "trayBack", dur: east ? R.trayFar : R.tray },
      { id: "stow", dur: R.stow },
      { id: "close", dur: R.close },
      { id: "toDish", dur: east ? R.far : R.near },
      ...(o.meal.utensil === "hands" ? [] : [{ id: "tool", dur: R.tool }]),
      { id: "pick", dur: R.pick },
      { id: "carry", dur: R.carry.meal },
      { id: "step", dur: R.step },
      { id: "put", dur: R.put },
    ];
  }
  if (o.kind === "ice")
    return [
      { id: "toShelf", dur: R.mid },
      { id: "take", dur: R.take },
      { id: "toWell", dur: R.near },
      { id: "set", dur: R.set },
      { id: "open", dur: R.lid },
      { id: "scoopOut", dur: R.scoop.take },
      { id: "dig", dur: R.scoop.dig },
      { id: "serve", dur: R.scoop.serve },
      { id: "scoopBack", dur: R.scoop.back },
      { id: "close", dur: R.lid },
      { id: "tool", dur: R.tool },
      { id: "pick", dur: R.pick },
      { id: "carry", dur: R.carry.meal },
      { id: "step", dur: R.step },
      { id: "put", dur: R.put },
    ];
  return [
    { id: "toCabinet", dur: R.far },
    { id: "open", dur: R.open },
    { id: "grab", dur: R.grab },
    { id: "close", dur: R.close },
    { id: "carry", dur: R.carry.snack },
    { id: "step", dur: R.step },
    { id: "put", dur: R.put },
  ];
}

export function prepSeconds(o: PlajOrder): number {
  return robotSteps(o).reduce((s, x) => s + x.dur, 0);
}

// When a robot step starts, from the start of the preparation.
export function stepStart(o: PlajOrder, id: string): number {
  let at = 0;
  for (const s of robotSteps(o)) {
    if (s.id === id) return at;
    at += s.dur;
  }
  throw new Error(`no robot step ${id} for ${orderId(o)}`);
}

export function clearSeconds(): number {
  const C = ROBOT.clear;
  return C.out + C.take + C.back + C.drop + C.home;
}

// --- the engram's beats --------------------------------------------------------------------------------------------
export const GUEST = {
  // At the counter: step in, order, wait, take it (the hand closes `grab` into the take), step back, turn to the way.
  in: 0.9,
  order: 1.0,
  wait: 0.35,
  take: 1.2,
  grab: 0.45,
  back: 0.9,
  turn: 0.6,
  // At the lounger: sit on its side facing the stand, then make the order ready (the meal onto the lap, the
  // utensil in hand; the glass to the resting hold).
  sit: 2.4,
  settle: 1.4,
  loop: { meal: 3.2, drink: 3.6 },
  // The way back: the order back to the carrying hold, up, turn to the way; at the counter turn to it, step in to its
  // west end, set the empties down there, step back to the stand.
  unsettle: 1.2,
  home: { turn: 0.6, in: 1.1, set: 1.2, back: 1.1 },
};

// The walk between the counter and a lounger: the house's stroll pace (twice the walking time, like `read` and the
// park's buffet), and the budget is the longest way from the counter's stand to any lounger's stand
// (tests/plaj/buffet-moves.test.ts holds every lounger to it). A shorter way leaves a quiet pause, seated.
export const EASE = 2.0;
export const WAY = 26.0;

export const WAY_SPEC: WalkSpec = { easeMm: Math.round(WAY * EASE * 1000), minMs: 0, grainMs: 1 };

export function waySeconds(walkMms: number | null | undefined): number {
  return walkMs(WAY_SPEC, walkMms) / 1000;
}

// The stroll's own time over a route of `metres`, at a pace: never longer than the budget.
export function strollSeconds(metres: number, walkMms: number | null | undefined): number {
  return Math.min(waySeconds(walkMms), walkMs({ easeMm: Math.round(metres * EASE * 1000), minMs: 0, grainMs: 1 }, walkMms) / 1000);
}

// How long the snack's pack takes to open on the lap: the house snack's own prep (salon/snacks.ts SNACKING.prep).
export const SNACK_OPEN = { tear: 1.9, lid: 1.9, wrap: 1.7, peel: 2.4, citrus: 2.6, none: 0.8 };

export function openSeconds(s: Snack): number {
  const P = SNACK_OPEN;
  switch (coverOf(s)) {
    case "strip":
      return P.tear;
    case "lid":
      return P.lid;
    case "wrap":
      return P.wrap;
    case "peel":
      return s.eat === "pick" ? P.citrus : P.peel;
    default:
      return P.none;
  }
}

// Whole milliseconds, so the legs the server adds up and the move's own times agree to the millisecond.
const ms = (v: number) => Math.round(v * 1000) / 1000;

export type Times = {
  // Move time when the robot starts, when the order stands on the counter and the robot has let go of it, when the
  // engram's hand closes on it, and when the engram leaves the counter's stand on its way.
  start: number;
  ready: number;
  grab: number;
  leave: number;
  // The walk's budget at this pace, the lounger's beats after it, the whole enter.
  walk: number;
  settle: number;
  enter: number;
  // The exit: the order back in the carrying hold and the pause seated (unsettle), the walk's budget (rise, turn and
  // the walk itself inside it, from the stand), the counter's end; the whole exit.
  unsettle: number;
  home: number;
  exit: number;
};

export function settleOf(o: PlajOrder): number {
  return o.kind === "snack" ? openSeconds(o.snack) : GUEST.settle;
}

export function loopOf(o: PlajOrder): number {
  if (o.kind === "snack") return { pick: 3.2, bite: 3.0, spoon: 3.2 }[o.snack.eat];
  return dished(o) ? GUEST.loop.meal : GUEST.loop.drink;
}

// The rise from the lounger, and the turn to the way: inside the exit before the walk.
export const RISE = GUEST.sit;

export function timesOf(o: PlajOrder, walkMms: number | null | undefined = STAGE_WALK_MMS): Times {
  const G = GUEST;
  const start = ms(G.in + G.order);
  const ready = ms(start + prepSeconds(o));
  const grab = ms(ready + G.wait + G.grab);
  const leave = ms(ready + G.wait + G.take + G.back + G.turn);
  const walk = ms(waySeconds(walkMms));
  const settle = ms(G.sit + settleOf(o));
  const enter = ms(leave + walk + settle);
  const unsettle = ms(G.unsettle + RISE + G.turn);
  const H = G.home;
  const home = ms(H.turn + H.in + H.set + H.back);
  return { start, ready, grab, leave, walk, settle, enter, unsettle, home, exit: ms(unsettle + walk + home) };
}

// The paced legs the server adds up for the move's enter and exit at a walking speed (anims::paced): the counter's
// end and the lounger's end are fixed, the walk follows the speed.
export function buffetLegs(o: PlajOrder, walkMms: number | null | undefined): LegTime[] {
  const T = timesOf(o, walkMms);
  const walk = (phase: "enter" | "exit"): LegTime => ({ phase, kind: "walk", station: LOUNGER_ITEM, dur: T.walk, ease_mm: WAY_SPEC.easeMm, min_ms: WAY_SPEC.minMs, grain_ms: WAY_SPEC.grainMs });
  return [
    { phase: "enter", kind: "counter", station: COUNTER_ITEM, dur: T.leave },
    walk("enter"),
    { phase: "enter", kind: "lounger", station: LOUNGER_ITEM, dur: T.settle },
    { phase: "exit", kind: "lounger", station: LOUNGER_ITEM, dur: T.unsettle },
    walk("exit"),
    { phase: "exit", kind: "counter", station: COUNTER_ITEM, dur: T.home },
  ];
}

export const BUFFET_STOPS = [COUNTER_ITEM, LOUNGER_ITEM, COUNTER_ITEM];

// How long the engram's copy of what stands on the counter fades in over the robot's layer's copy as its hand closes
// on it (or out, under it, as its move ends with the empties set down): at least nine frames at 60 fps, so no frame
// changes a prop's opacity by more than an eighth.
export const HANDOVER = 0.15;
