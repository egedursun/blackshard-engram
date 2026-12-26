import { FLOOR_KITS } from "./chores/floor";
import { KITCHEN_KITS } from "./chores/kitchen";
import { LINEN_KITS } from "./chores/linen";
import type { Kit } from "./types";

export const KITS: Kit[] = [...FLOOR_KITS, ...KITCHEN_KITS, ...LINEN_KITS];
