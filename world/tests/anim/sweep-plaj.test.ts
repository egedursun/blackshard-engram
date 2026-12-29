import "../plaj/fixture";
import { BEACH_KITS } from "../../src/anim/kits/plaj/moves";
import { copiesOf } from "../../src/anim/spots";
import { sweepSuite } from "./suite";

// Every beach move at every copy of its item: the four lanes, the twelve loungers, the four towel places, the
// sandcastle place, the three sunset benches and the jetty's stone basket (the move-wide gates take one of each).
sweepSuite("plaj", BEACH_KITS, (m) => copiesOf(m.item!).map((s) => s.id));
