import { BATH_KITS } from "./private/bath";
import { BED_KITS } from "./private/bed";
import { CRYO_KITS } from "./private/cryo";
import { GYM_KITS } from "./private/gym";
import { ROOM_KITS } from "./private/room";
import { WINE_KITS } from "./private/wine";
import type { Kit } from "./types";

export const KITS: Kit[] = [...BED_KITS, ...GYM_KITS, ...BATH_KITS, ...ROOM_KITS, ...WINE_KITS, ...CRYO_KITS];
