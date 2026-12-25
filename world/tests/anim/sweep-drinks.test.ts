import { KITS } from "../../src/anim/kits/salon";
import { beverageOfMove } from "../../src/items/beverages";
import { sweepSuite } from "./suite";

sweepSuite(
  "drinks",
  KITS.map((k) => ({ ...k, moves: k.moves.filter((m) => beverageOfMove(m.id)) })),
);
