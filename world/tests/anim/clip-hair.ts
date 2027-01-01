import { BEARD_STYLES, BUILDS, HAIR_STYLES, OUTFITS, lookFor, type BodyType } from "../../src/character/outfit";
import { clipSuite, type Variant } from "./clip";
import type { Slice } from "./slice";

const HAIR = /^body\.(hair|beard|stubble)/;

function variants(body: BodyType): Variant[] {
  const base = OUTFITS[body];
  const out: Variant[] = [];
  for (const build of BUILDS) {
    for (const style of HAIR_STYLES) out.push({ name: `${style} hair ${build}`, look: lookFor(body, { ...base, hair: { ...base.hair, style } }, build), only: HAIR });
    for (const style of BEARD_STYLES) out.push({ name: `${style} ${build}`, look: lookFor(body, { ...base, beard: { style, color: base.hair.color, stubble: base.skin.shade } }, build), only: HAIR });
  }
  return out;
}

// Split into 9 slices (clip-hair.1.test.ts to clip-hair.9.test.ts) so no CI shard holds a file over about ten minutes.
export function suite(slice?: Slice): void {
  clipSuite("hair and beards", variants, slice);
}
