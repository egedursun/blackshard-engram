import type { Kit } from "../types";
import { LOUNGER_ORDERS } from "./buffet";
import { notePlaj } from "./states";

// STUB (moves owner replaces): the engram's beach moves. The lounger's kit lists the buffet's lounger orders too
// (LOUNGER_ORDERS from ./buffet); until the moves land, the buffet registers that kit here on its own branch.
export const BEACH_KITS: Kit[] = [{ kind: "plaj_lounger", moves: [...LOUNGER_ORDERS], fx: (live) => (st) => notePlaj(live.id, st) }];
