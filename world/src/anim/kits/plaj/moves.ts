import "../../../fx/props/plaj";
import type { FxState, Kit, Live } from "../types";
import { LOUNGER_ORDERS } from "./buffet";
import { plajSandcastle } from "./castle";
import { skipFx } from "./fx";
import { plajSunbathe, readLounger } from "./lounge";
import { plajSkip } from "./skip";
import { notePlaj } from "./states";
import { plajSunset } from "./sunset";
import { plajSwim } from "./swim";
import { plajTowel } from "./towel";

// The engram's beach moves, by the item they are played at: swimming in a lane, the lounger (sunbathing, reading,
// and the buffet's orders eaten or drunk there, LOUNGER_ORDERS from ./buffet), the towel place, the sandcastle
// place, the sunset bench and the jetty's stone basket. Every beach item publishes its live state (states.ts), so
// the stock layer (station/plaj/stock.ts) and the buffet's robot follow the play on exactly its clock.
const note = (live: Live) => (st: FxState) => notePlaj(live.id, st);

export const BEACH_KITS: Kit[] = [
  { kind: "plaj_lane", moves: [plajSwim], fx: note },
  { kind: "plaj_lounger", moves: [plajSunbathe, readLounger, ...LOUNGER_ORDERS], fx: note },
  { kind: "plaj_towel", moves: [plajTowel], fx: note },
  { kind: "plaj_sandcastle", moves: [plajSandcastle], fx: note },
  { kind: "plaj_sunset_bench", moves: [plajSunset], fx: note },
  { kind: "plaj_skip", moves: [plajSkip], fx: skipFx },
];
