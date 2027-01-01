import { SERVED, lookFor, outfitOf, type BodyType } from "../../src/character/outfit";
import type { Look, Worn } from "../../src/protocol";
import { clipSuite, type Variant } from "./clip";
import type { Slice } from "./slice";

const SHOES = ["dress_shoes", "boots", "heels", "sandals", "slippers", "barefoot"];

const SOCKS = ["short_socks", "long_socks", "over_knee_socks"];

const worn = (piece: string, colour: string | null): Worn => ({ piece, colour, pattern: "plain", tone: null });

function dressed(body: BodyType, look: Partial<Look>) {
  return lookFor(body, outfitOf({ ...SERVED[body], ...look }, body), "medium");
}

function variants(body: BodyType): Variant[] {
  return [
    ...SHOES.flatMap((shoe) => [
      { name: `${shoe} under shorts`, look: dressed(body, { top: worn("tshirt", "white"), outer: null, bottom: worn("shorts", "grey"), shoes: worn(shoe, shoe === "barefoot" ? null : "brown") }) },
      { name: `${shoe} under trousers`, look: dressed(body, { shoes: worn(shoe, shoe === "barefoot" ? null : "brown") }) },
    ]),
    ...SOCKS.map((sock) => ({ name: `${sock} under a skirt`, look: dressed(body, { top: worn("tshirt", "white"), outer: null, bottom: worn("skirt", "grey"), socks: worn(sock, "black") }) })),
  ];
}

// Split into 16 slices (clip-shoes.1.test.ts to clip-shoes.16.test.ts) so no CI shard holds a file over about ten minutes.
export function suite(slice?: Slice): void {
  clipSuite("shoes", variants, slice);
}
