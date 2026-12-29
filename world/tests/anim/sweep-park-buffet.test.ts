import { KITS } from "../../src/anim/kits";
import { copiesOf } from "../../src/anim/spots";
import { lookOf } from "../../src/fx/props/meals";
import { SERVED } from "../../src/items/meals";
import { THERMOS_DRINKS, buffetMove, picnicMove, thermosMove } from "../../src/anim/kits/park/buffet-plan";
import { sweepSuite } from "./suite";

// The park buffet: one picnic per way of eating (utensil and vessel) at every picnic place, and a thermos of tea and
// one of coffee at every bench (the move-wide gates take one copy of each).
const PICNICS = [...new Map(SERVED.map((m) => [`${m.utensil}:${lookOf(m.id).vessel}`, picnicMove(m)])).values()];
const SWEPT = new Set([...PICNICS, thermosMove({ id: THERMOS_DRINKS[0] }), thermosMove({ id: THERMOS_DRINKS[2] })]);

sweepSuite(
  "park buffet",
  KITS.filter((k) => k.kind === "park_picnic" || k.kind === "park_bench").map((k) => ({ ...k, moves: k.moves.filter((m) => buffetMove(m.id) && SWEPT.has(m.id)) })),
  (m) => copiesOf(m.item!).map((s) => s.id),
);
