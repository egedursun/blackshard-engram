import { CIGAR_KITS } from "./terrace/cigar";
import { CIGARETTE_KITS } from "./terrace/cigarette";
import { COFFEE_KITS } from "./terrace/coffee";
import { ICE_KITS } from "./terrace/icecream";
import { TEA_KITS } from "./terrace/tea";
import type { Kit } from "./types";

export const TERRACE_KITS: Kit[] = [...CIGARETTE_KITS, ...CIGAR_KITS, ...TEA_KITS, ...COFFEE_KITS, ...ICE_KITS];

export const KITS: Kit[] = TERRACE_KITS;
