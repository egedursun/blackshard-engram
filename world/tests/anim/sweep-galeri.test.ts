import { KITS } from "../../src/anim/kits/galeri";
import { copiesOf } from "../../src/anim/spots";
import { useStation } from "../station-setup";
import { sweepSuite } from "./suite";

useStation();

// The gallery's pastimes at every copy of their items: every work of the collection, every slot of the drawings wall,
// all eight sculptures, every hall bench and every stone seat along the pool.
sweepSuite("galeri", KITS, (m) => copiesOf(m.item!).map((s) => s.id));
