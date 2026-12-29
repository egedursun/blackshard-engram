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

export const KAFE_EAT = "kafe_eat.";
export const KAFE_DRINK = "kafe_drink.";

export function kafeMove(move: string | null | undefined): boolean {
  return !!move && (move.startsWith(KAFE_EAT) || move.startsWith(KAFE_DRINK));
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

// Orders asked while the guest already sits at a café table (served there right after the current one, without
// standing up): the server tells the screen the moment they are asked (a planned activity naming the table and
// the café move), so the kitchen starts making them right away (station/kafe/service.ts). `at` is in actor time.
export type KafeOrder = { id: number; table: string; move: string; at: number; status: "planned" | "gone" };

export const KAFE_ORDERS = new Map<number, KafeOrder>();

export const KAFE_ORDER_KEEP = 3600;

export function noteKafeOrder(v: { activity_id: number; status: string; item: string | null; animation: string }, at: number): void {
  const known = KAFE_ORDERS.get(v.activity_id);
  if (v.status === "planned") {
    if (v.item && kafeMove(v.animation)) KAFE_ORDERS.set(v.activity_id, { id: v.activity_id, table: v.item, move: v.animation, at, status: "planned" });
  } else if (known && (v.status === "cancelled" || v.status === "cut")) KAFE_ORDERS.set(v.activity_id, { ...known, status: "gone" });
  for (const [id, o] of KAFE_ORDERS) if (at - o.at > KAFE_ORDER_KEEP) KAFE_ORDERS.delete(id);
}
