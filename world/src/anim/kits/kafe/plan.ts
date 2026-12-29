import type { FxState } from "../types";

// The café service timeline, shared by the guest's moves (kits/kafe), the service robots (station/kafe) and the
// tests. It has no scene or station imports so both lazy chunks can use it.
//
// A served move runs on one clock that starts when the guest begins to sit:
//   0 .. SIT                 the guest pulls the chair and sits (house desk sitting)
//   SIT .. READY             the barista or the cook makes the order and sets it on the kitchen pass (times.ts)
//   depart - LOAD .. depart  the table's service robot takes it off the pass
//   depart .. ARRIVE         it walks its fixed rail to the table's serve spot
//   ARRIVE .. ARRIVE + PLACE it lowers the dish or drink onto the table (resting there from SET), lets go at
//                            HAND and straightens
//   .. ENTER                 the guest settles (cutlery or cup in hand); then the loop eats or sips
// `depart` is ARRIVE minus the rail's walk, so the order always arrives at the same moment and the robot
// walks every rail at the same pace. After the guest has left, the robot comes back and clears the table.

export const SERVE = {
  sit: 3.0,
  speed: 1.5,
  load: 2.0,
  // The longest walk of any rail, in seconds at `speed`: every order leaves the pass this long, at most, before
  // it reaches its table (tests/kafe/service.test.ts holds every rail to it).
  reach: 14.5,
  place: 2.2,
  set: 0.9,
  show: 0.15,
  hand: 1.1,
  settle: 1.4,
  turn: 0.6,
  clear: { wait: 1.0, pick: 2.0, unload: 1.2 },
  exit: 3.0,
  loop: { eat: 3.2, sip: 3.6 },
};

export const KAFE_TABLE = "cafe_table";

import { KAFE_DRINK, KAFE_EAT, RESTORAN_DRINK, RESTORAN_EAT } from "../../../live/kafe-orders";

export { KAFE_DRINK, KAFE_EAT, kafeMove } from "../../../live/kafe-orders";

// The table-served places of Kafe sokak: the café and the restaurant serve the same menus on the same timeline, each
// under its own move names, at its own guest table, with its own longest rail (`reach`, seconds at SERVE.speed).
export type Served = { id: "kafe" | "restoran"; eat: string; drink: string; item: string; reach: number };

export const KAFE_SERVED: Served = { id: "kafe", eat: KAFE_EAT, drink: KAFE_DRINK, item: KAFE_TABLE, reach: SERVE.reach };

export const RESTORAN_SERVED: Served = { id: "restoran", eat: RESTORAN_EAT, drink: RESTORAN_DRINK, item: "restoran_table", reach: 18.5 };

export const SERVED_PLACES: Served[] = [KAFE_SERVED, RESTORAN_SERVED];

export function servedOf(move: string | null | undefined): Served | null {
  return (move && SERVED_PLACES.find((v) => move.startsWith(v.eat) || move.startsWith(v.drink))) || null;
}

export function servedMove(move: string | null | undefined): boolean {
  return servedOf(move) !== null;
}

export function walkSeconds(length: number): number {
  return length / SERVE.speed;
}

export function longestRail(): number {
  return SERVE.reach * SERVE.speed;
}

export type P2 = [number, number];

export function railLength(route: P2[]): number {
  let n = 0;
  for (let i = 1; i < route.length; i++) n += Math.hypot(route[i][0] - route[i - 1][0], route[i][1] - route[i - 1][1]);
  return n;
}

export function departOf(route: P2[], arrive: number): number {
  return arrive - walkSeconds(railLength(route));
}

// The latest live state of every café guest table, written by the table's kit effect each frame and read by the
// service robots.
export const TABLE_STATES = new Map<string, FxState>();

// The actors' clock as the café tables last saw it, stamped with the service's frame count: while a café table is
// live this frame, the robots run on exactly the clock the guest's move runs on (also in frozen captures).
export const TABLE_CLOCK = { time: 0, frame: -1, now: 0 };

// The seats' clock for one frame of the venue robots, read once and shared by every service that frame (the café,
// the restaurant and the bar run on the same clock as the guests' moves). While a seat published this frame it is
// the guests' own time; otherwise it carries on from the last offset to the frame clock, so the robots never jump
// when the guests stop publishing (or start again).
let tableOffset = 0;
export function readTableClock(animTime: number): number {
  const fresh = TABLE_CLOCK.frame === TABLE_CLOCK.now;
  TABLE_CLOCK.now++;
  if (fresh) tableOffset = TABLE_CLOCK.time - animTime;
  return animTime + tableOffset;
}

export { KAFE_ORDER_KEEP, KAFE_ORDERS, noteKafeOrder, type KafeOrder } from "../../../live/kafe-orders";
