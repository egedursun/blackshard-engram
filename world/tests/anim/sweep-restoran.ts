import { RESTORAN_KITS } from "../../src/anim/kits/kafe";
import { copiesOf } from "../../src/anim/spots";
import { installKafeSokak } from "../restoran/fixture";
import { RESTORAN_ORDERS } from "../restoran/orders";
import { sweepSuite } from "./suite";
import type { Slice } from "./slice";

installKafeSokak();

// Split into 3 slices (sweep-restoran.1.test.ts to sweep-restoran.3.test.ts) so no CI shard holds a file over about ten minutes.
// Every way of eating and drinking at every one of the restaurant's 40 tables, linen and place setting included.
export function suite(slice?: Slice): void {
  sweepSuite(
    "restoran",
    RESTORAN_KITS.map((k) => ({ ...k, moves: k.moves.filter((m) => RESTORAN_ORDERS.includes(m.id)) })),
    (m) => copiesOf(m.item!).map((s) => s.id),
    slice,
  );
}
