import { BARSOKAK_KITS } from "../../src/anim/kits/barsokak";
import { BAR_SIPS } from "../../src/anim/kits/bar/moves";
import { copiesOf } from "../../src/anim/spots";
import { installKafeSokak } from "../restoran/fixture";
import { sweepSuite } from "./suite";

installKafeSokak();

// One drink per kind of glass, mounted, served and sipped at every stool of the counter and every high table.
sweepSuite(
  "barsokak",
  BARSOKAK_KITS.map((k) => ({ ...k, moves: k.moves.filter((m) => BAR_SIPS.some((d) => m.id.endsWith(`.${d}`))) })),
  (m) => copiesOf(m.item!).map((s) => s.id),
);
