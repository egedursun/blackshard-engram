import { KAMP_KITS } from "../../src/anim/kits/kamp";
import { copiesOf } from "../../src/anim/spots";
import { installKamp } from "../kamp/fixture";
import { sweepSuite } from "./suite";

installKamp();

// Every camp move at every copy of its place (every camp chair for a drink).
sweepSuite(
  "kamp",
  KAMP_KITS,
  (m) => copiesOf(m.item!).map((s) => s.id),
);
