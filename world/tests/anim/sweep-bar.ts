import { BAR_KITS } from "../../src/anim/kits/bar";
import { sweepSuite } from "./suite";
import type { Slice } from "./slice";

// Split into 5 slices (sweep-bar.1.test.ts to sweep-bar.5.test.ts) so no CI shard holds a file over about ten minutes.
export function suite(slice?: Slice): void {
  sweepSuite("bar", BAR_KITS, undefined, slice);
}
