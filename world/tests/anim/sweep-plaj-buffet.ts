import { BUFFET_KITS, LOUNGER_ORDERS } from "../../src/anim/kits/plaj/buffet";
import { copiesOf } from "../../src/anim/spots";
import { sweepSuite } from "./suite";
import type { Slice } from "./slice";

// Split into 8 slices (sweep-plaj-buffet.1.test.ts to sweep-plaj-buffet.8.test.ts) so no CI shard holds a file over about ten minutes.
// Every beach buffet order at every one of the twelve loungers (the move-wide gates take one lounger).
export function suite(slice?: Slice): void {
  sweepSuite(
    "plaj buffet",
    [{ kind: "plaj_lounger", moves: LOUNGER_ORDERS }, ...BUFFET_KITS],
    (m) => copiesOf(m.item!).map((s) => s.id),
    slice,
  );
}
