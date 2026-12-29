import { KAFE_KITS } from "../../src/anim/kits/kafe";
import { installKafe } from "../kafe/fixture";
import { ORDER_MOVES } from "../kafe/orders";
import { sweepSuite } from "./suite";

installKafe();

sweepSuite(
  "kafe",
  KAFE_KITS.map((k) => ({ ...k, moves: k.moves.filter((m) => ORDER_MOVES.includes(m.id)) })),
);
