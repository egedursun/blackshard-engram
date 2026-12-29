import { KITS } from "../../src/anim/kits/park";
import { MOVES as CALM } from "../../src/anim/kits/park/calm";
import { copiesOf } from "../../src/anim/spots";
import { sweepSuite } from "./suite";

// The park's calm pastimes at every copy of their items: every bench, lawn place, mat place and the jetty.
const ids = new Set(CALM.map((m) => m.id));
sweepSuite(
  "park calm",
  KITS.map((k) => ({ ...k, moves: k.moves.filter((m) => ids.has(m.id)) })).filter((k) => k.moves.length),
  (m) => copiesOf(m.item!).map((s) => s.id),
);
