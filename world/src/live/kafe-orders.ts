// The café's move names and the orders asked while the guest sits at a café table, kept apart from the café kit so
// the live state can note an order at startup without loading the kit (anim/kits/kafe/plan.ts re-exports all of it).

export const KAFE_EAT = "kafe_eat.";
export const KAFE_DRINK = "kafe_drink.";

export function kafeMove(move: string | null | undefined): boolean {
  return !!move && (move.startsWith(KAFE_EAT) || move.startsWith(KAFE_DRINK));
}

// The restaurant serves the same orders under its own move names, on the same chained-order path.
export const RESTORAN_EAT = "restoran_eat.";
export const RESTORAN_DRINK = "restoran_drink.";

export function tableMove(move: string | null | undefined): boolean {
  return kafeMove(move) || (!!move && (move.startsWith(RESTORAN_EAT) || move.startsWith(RESTORAN_DRINK)));
}

// Orders asked while the guest already sits at a café table (served there right after the current one, without
// standing up): the server tells the screen the moment they are asked (a planned activity naming the table and
// the café move), so the kitchen starts making them right away (station/kafe/service.ts). `at` is in actor time.
export type KafeOrder = { id: number; table: string; move: string; at: number; status: "planned" | "gone" };

export const KAFE_ORDERS = new Map<number, KafeOrder>();

export const KAFE_ORDER_KEEP = 3600;

export function noteKafeOrder(v: { activity_id: number; status: string; item: string | null; animation: string }, at: number): void {
  const known = KAFE_ORDERS.get(v.activity_id);
  if (v.status === "planned") {
    if (v.item && tableMove(v.animation)) KAFE_ORDERS.set(v.activity_id, { id: v.activity_id, table: v.item, move: v.animation, at, status: "planned" });
  } else if (known && (v.status === "cancelled" || v.status === "cut")) KAFE_ORDERS.set(v.activity_id, { ...known, status: "gone" });
  for (const [id, o] of KAFE_ORDERS) if (at - o.at > KAFE_ORDER_KEEP) KAFE_ORDERS.delete(id);
}
