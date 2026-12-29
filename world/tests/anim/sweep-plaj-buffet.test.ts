import { BUFFET_KITS, LOUNGER_ORDERS } from "../../src/anim/kits/plaj/buffet";
import { copiesOf } from "../../src/anim/spots";
import { sweepSuite } from "./suite";

// Every beach buffet order at every one of the twelve loungers (the move-wide gates take one lounger).
sweepSuite(
  "plaj buffet",
  [{ kind: "plaj_lounger", moves: LOUNGER_ORDERS }, ...BUFFET_KITS],
  (m) => copiesOf(m.item!).map((s) => s.id),
);
