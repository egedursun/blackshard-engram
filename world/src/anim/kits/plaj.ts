import { BEACH_KITS } from "./plaj/moves";
import { BUFFET_KITS } from "./plaj/buffet";
import type { Kit } from "./types";

// Yapay plaj: the engram's beach moves (plaj/moves.ts: swimming in a lane, the lounger, the towel, the sandcastle,
// the sunset bench, skipping stones, reading on a lounger) and the buffet's orders eaten or drunk on a lounger
// (plaj/buffet.ts).
export const KITS: Kit[] = [...BEACH_KITS, ...BUFFET_KITS];
