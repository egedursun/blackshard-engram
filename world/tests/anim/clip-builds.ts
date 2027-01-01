import { lookFor } from "../../src/character/outfit";
import { clipSuite } from "./clip";
import type { Slice } from "./slice";

// Split into 2 slices (clip-builds.1.test.ts to clip-builds.2.test.ts) so no CI shard holds a file over about ten minutes.
export function suite(slice?: Slice): void {
  clipSuite("builds", (body) => (["slim", "large"] as const).map((build) => ({ name: build, look: lookFor(body, undefined, build) })), slice);
}
