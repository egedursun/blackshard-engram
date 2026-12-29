import { KAMP_KITS } from "../../src/anim/kits/kamp";
import { copiesOf } from "../../src/anim/spots";
import { atFire, firePastime } from "../../src/anim/kits/kamp/fire";
import { installKamp } from "../kamp/fixture";
import { sweepSuite } from "./suite";

installKamp();

// Every camp move at every copy of its place (every camp chair for a drink; the fire pastimes at the two chairs at the
// fire, the only ones the server gives them, kamp.rs at_fire).
sweepSuite(
  "kamp",
  KAMP_KITS,
  (m) => copiesOf(m.item!).filter((s) => !firePastime(m.id) || atFire(s)).map((s) => s.id),
);
