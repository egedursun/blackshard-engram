import { KITS } from "../../src/anim/kits";
import { KAFE_KITS } from "../../src/anim/kits/kafe";
import { copiesOf } from "../../src/anim/spots";
import { installKafe } from "../kafe/fixture";
import { ORDER_MOVES } from "../kafe/orders";
import { sweepSuite } from "./suite";

installKafe();

// Every way of eating and drinking at every one of the 18 tables (the move-wide gates take one table).
sweepSuite(
  "kafe",
  KAFE_KITS.map((k) => ({ ...k, moves: k.moves.filter((m) => ORDER_MOVES.includes(m.id)) })),
  (m) => copiesOf(m.item!).map((s) => s.id),
);

// The café WC is a copy of the house toilet cabin, so the house toilet move is swept there too.
sweepSuite(
  "kafe wc",
  KITS.filter((k) => k.kind === "toilet"),
);
