import { LINEN_KITS } from "../../src/anim/kits/chores/linen";
import { MAKE_BED_MOVE } from "../../src/anim/kits/chores/linen/bed";
import { sweepSuite } from "./suite";

sweepSuite("chores linen", [...LINEN_KITS, { kind: "bed", moves: [MAKE_BED_MOVE] }]);
