import { SERVED, lookFor, outfitOf, type BodyType } from "../../src/character/outfit";
import type { Look, Worn } from "../../src/protocol";
import { clipSuite, type Variant } from "./clip";
import type { Slice } from "./slice";

const ONES = ["dress", "jumpsuit", "bathrobe", "swimsuit"];

const worn = (piece: string, colour: string): Worn => ({ piece, colour, pattern: "plain", tone: null });

function dressed(body: BodyType, look: Partial<Look>) {
  return lookFor(body, outfitOf({ ...SERVED[body], ...look }, body), "medium");
}

function variants(body: BodyType): Variant[] {
  return [
    ...ONES.map((one) => ({ name: one, look: dressed(body, { one_piece: worn(one, "grey"), top: null, outer: null, bottom: null }) })),
    { name: "swim shirt and swim shorts", look: dressed(body, { top: worn("swim_shirt", "grey"), outer: null, bottom: worn("swim_shorts", "grey") }) },
    { name: "pyjamas", look: dressed(body, { top: worn("pyjama_top", "grey"), outer: null, bottom: worn("pyjama_bottoms", "grey") }) },
    { name: "suit with a tie", look: dressed(body, { top: worn("shirt", "white"), outer: worn("jacket", "grey"), bottom: worn("trousers", "grey"), extras: [worn("tie", "red")] }) },
    { name: "tie on a shirt", look: dressed(body, { top: worn("shirt", "white"), outer: null, bottom: worn("trousers", "grey"), extras: [worn("tie", "red")] }) },
  ];
}

// Split into 10 slices (clip-ones.1.test.ts to clip-ones.10.test.ts) so no CI shard holds a file over about ten minutes.
export function suite(slice?: Slice): void {
  clipSuite("one-pieces", variants, slice);
}
