import { SERVED, lookFor, outfitOf, type BodyType } from "../../src/character/outfit";
import type { Look, Worn } from "../../src/protocol";
import { clipSuite, type Variant } from "./clip";
import type { Slice } from "./slice";

const TOPS = ["tshirt", "long_sleeve", "shirt", "sweater", "hoodie", "tank_top", "swim_shirt"];

const worn = (piece: string, colour: string): Worn => ({ piece, colour, pattern: "plain", tone: null });

function dressed(body: BodyType, look: Partial<Look>) {
  return lookFor(body, outfitOf({ ...SERVED[body], ...look }, body), "medium");
}

function variants(body: BodyType): Variant[] {
  return TOPS.flatMap((top) => [
    { name: `${top} alone`, look: dressed(body, { top: worn(top, "grey"), outer: null }) },
    { name: `${top} under the jacket`, look: dressed(body, { top: worn(top, "grey"), outer: worn("jacket", "navy") }) },
  ]);
}

// Split into 9 slices (clip-tops.1.test.ts to clip-tops.9.test.ts) so no CI shard holds a file over about ten minutes.
export function suite(slice?: Slice): void {
  clipSuite("tops", variants, slice);
}
