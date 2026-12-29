import type { Kit, MoveDef } from "../types";
import { buffetMove } from "./buffet-guest";
import { BEACH_ORDERS } from "./buffet-plan";

// The beach buffet's orders, eaten or drunk on a lounger: every cold-buffet meal (`plaj_eat.<meal>`), every cold
// house beverage (`plaj_drink.<beverage>`), the house snacks (`plaj_snack.<snack>`) and the ice cream
// (`plaj_ice_cream`), each with the stops counter → lounger → counter. The lounger's kit (moves.ts) lists them.
// The counter itself needs no effect: what stands on it is drawn by the kiosk robot's layer
// (station/plaj/buffet.ts) and by the engram's move.
export const LOUNGER_ORDERS: MoveDef[] = BEACH_ORDERS.map(buffetMove);

export const BUFFET_KITS: Kit[] = [];
