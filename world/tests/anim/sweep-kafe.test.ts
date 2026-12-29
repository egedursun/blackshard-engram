import { KITS } from "../../src/anim/kits";
import { KAFE_KITS } from "../../src/anim/kits/kafe";
import { installKafe } from "../kafe/fixture";
import { ORDER_MOVES } from "../kafe/orders";
import { sweepSuite } from "./suite";

installKafe();

sweepSuite(
  "kafe",
  KAFE_KITS.map((k) => ({ ...k, moves: k.moves.filter((m) => ORDER_MOVES.includes(m.id)) })),
);

// The café WC is a copy of the house toilet cabin, so the house toilet move is swept there too.
sweepSuite(
  "kafe wc",
  KITS.filter((k) => k.kind === "toilet"),
);
