import type { Kit } from "../types";
import { CLEAN_KITS } from "./linen/bath";
import { BOARD_KITS } from "./linen/board";
import { LAUNDRY_KITS } from "./linen/laundry";

export const LINEN_KITS: Kit[] = [...LAUNDRY_KITS, ...BOARD_KITS, ...CLEAN_KITS];
