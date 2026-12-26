import { SERVED, lookFor, outfitOf, type BodyType } from "../../src/character/outfit";
import type { Look, Worn } from "../../src/protocol";
import { clipSuite, type Variant } from "./clip";

const BOTTOMS = ["jeans", "trousers", "joggers", "shorts", "skirt", "leggings"];

const worn = (piece: string, colour: string): Worn => ({ piece, colour, pattern: "plain", tone: null });

function dressed(body: BodyType, look: Partial<Look>) {
  return lookFor(body, outfitOf({ ...SERVED[body], ...look }, body), "medium");
}

function variants(body: BodyType): Variant[] {
  return BOTTOMS.flatMap((bottom) => [
    { name: `${bottom} under a T-shirt`, look: dressed(body, { top: worn("tshirt", "white"), outer: null, bottom: worn(bottom, "grey") }) },
    { name: `${bottom} under the jacket`, look: dressed(body, { top: worn("shirt", "white"), outer: worn("jacket", "brown"), bottom: worn(bottom, "grey") }) },
  ]);
}

clipSuite("bottoms", variants);
