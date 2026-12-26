import { KITS } from "../../src/anim/kits/salon";
import { snackOfMove } from "../../src/items/snacks";
import { sweepSuite } from "./suite";

sweepSuite(
  "salon",
  KITS.map((k) => ({ ...k, moves: k.moves.filter((m) => !snackOfMove(m.id)) })),
);
