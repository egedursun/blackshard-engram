import { KITS } from "../../src/anim/kits/tablet";
import { MOVES } from "../../src/anim/kits";
import { copiesOf } from "../../src/anim/spots";
import { useStation } from "../station-setup";
import { itemsFor } from "./harness";
import { sweepSuite } from "./suite";

useStation();
void MOVES;

// The tablet outside (anim/kits/tablet.ts): its move over the engram standing, and a board game on it at every copy of
// every station seat it is played at (the benches, the camp's chairs, the café's and the restaurant's tables, the
// bar's stools), the seat moves' own bench moves added by the registry.
sweepSuite("tablet", KITS, (m) => (m.item && m.item !== "in_place" ? copiesOf(m.item).map((s) => s.id) : itemsFor(m)));
