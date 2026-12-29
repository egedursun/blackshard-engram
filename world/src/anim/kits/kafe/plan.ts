import type { FxState } from "../types";

// The café service timeline, shared by the guest's moves (kits/kafe), the service robots (station/kafe) and the
// tests. It has no scene or station imports so both lazy chunks can use it.
//
// A served move runs on one clock that starts when the guest begins to sit:
//   0 .. SIT                 the guest pulls the chair and sits (house desk sitting)
//   depart - LOAD .. depart  the table's robot takes the order from its pass
//   depart .. ARRIVE         it walks its fixed rail to the table's serve spot
//   ARRIVE .. ARRIVE + PLACE it lowers the dish or drink onto the table (resting there from SET), lets go at
//                            HAND and straightens
//   .. ENTER                 the guest settles (cutlery or cup in hand); then the loop eats or sips
// `depart` is ARRIVE minus the rail's walk, so the order always arrives at the same moment and the robot
// walks every rail at the same pace. After the guest has left, the robot comes back and clears the table.

export const SERVE = {
  sit: 3.0,
  speed: 1.3,
  load: 2.0,
  arrive: 10.4,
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

export const KAFE_ENTER = SERVE.arrive + SERVE.place + SERVE.settle;

export const KAFE_HANDED = SERVE.arrive + SERVE.hand;

// The order rests on the table from KAFE_SET while the robot still holds it; the guest's own copy fades in there,
// under the robot's, and is fully shown before the robot lets go at KAFE_HANDED.
export const KAFE_SET = SERVE.arrive + SERVE.set;

export const KAFE_TABLE = "cafe_table";

export const KAFE_EAT = "kafe_eat.";
export const KAFE_DRINK = "kafe_drink.";

export function kafeMove(move: string | null | undefined): boolean {
  return !!move && (move.startsWith(KAFE_EAT) || move.startsWith(KAFE_DRINK));
}

export function walkSeconds(length: number): number {
  return length / SERVE.speed;
}

export function longestRail(): number {
  return (SERVE.arrive - SERVE.load) * SERVE.speed;
}

export type P2 = [number, number];

export function railLength(route: P2[]): number {
  let n = 0;
  for (let i = 1; i < route.length; i++) n += Math.hypot(route[i][0] - route[i - 1][0], route[i][1] - route[i - 1][1]);
  return n;
}

export function departOf(route: P2[]): number {
  return SERVE.arrive - walkSeconds(railLength(route));
}

// The latest live state of every café guest table, written by the table's kit effect each frame and read by the
// service robots.
export const TABLE_STATES = new Map<string, FxState>();

// The actors' clock as the café tables last saw it, stamped with the service's frame count: while a café table is
// live this frame, the robots run on exactly the clock the guest's move runs on (also in frozen captures).
export const TABLE_CLOCK = { time: 0, frame: -1, now: 0 };
