import { SERVED, lookFor, outfitOf, type BodyType } from "../../src/character/outfit";
import type { Look, Worn } from "../../src/protocol";
import { clipSuite, type Variant } from "./clip";
import type { Slice } from "./slice";

const worn = (piece: string, colour: string | null): Worn => ({ piece, colour, pattern: "plain", tone: null });

const hair = (style: string) => ({ style, colour: "brown", tone: null });

function dressed(body: BodyType, look: Partial<Look>) {
  return lookFor(body, outfitOf({ ...SERVED[body], ...look }, body), "medium");
}

function variants(body: BodyType): Variant[] {
  return [
    ...["hat", "beanie", "cap"].flatMap((piece) =>
      ["short", "long", "bun", "afro"].map((style) => ({ name: `${piece} over ${style} hair`, look: dressed(body, { hair: hair(style), head: worn(piece, "grey") }) })),
    ),
    { name: "glasses", look: dressed(body, { eyewear: worn("glasses", "black") }) },
    { name: "sunglasses", look: dressed(body, { eyewear: worn("sunglasses", "black") }) },
    { name: "scarf, necklace, earrings and watch", look: dressed(body, { extras: [worn("scarf", "red"), worn("necklace", null), worn("earrings", null), worn("watch", null)] }) },
    { name: "backpack", look: dressed(body, { extras: [worn("backpack", "green")] }) },
    { name: "headphones over a beanie", look: dressed(body, { head: worn("beanie", "grey"), extras: [worn("headphones", "black")] }) },
    { name: "headphones over long hair", look: dressed(body, { hair: hair("long"), extras: [worn("headphones", "black")] }) },
  ];
}

// Split into 14 slices (clip-accessories.1.test.ts to clip-accessories.14.test.ts) so no CI shard holds a file over about ten minutes.
export function suite(slice?: Slice): void {
  clipSuite("accessories", variants, slice);
}
