import { BENCH_KITS } from "./hobby/bench";
import { CRAFT_KITS } from "./hobby/craft";
import { FLOOR_KITS } from "./hobby/floor";
import { POTTERY_KIT } from "./hobby/pottery";
import type { Kit } from "./types";

export const KITS: Kit[] = [...CRAFT_KITS, POTTERY_KIT, ...BENCH_KITS, ...FLOOR_KITS];
