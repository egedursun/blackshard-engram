import { SERVED, lookFor, outfitOf, type BodyType } from "../../src/character/outfit";
import type { Look, Worn } from "../../src/protocol";
import { clipSuite, type Variant } from "./clip";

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

clipSuite("shoes", variants);
