import { TABLE_CLOCK, TABLE_STATES } from "./kafe/plan";
import { BAR_COUNTER_MOVES, BAR_TABLE_MOVES } from "./barsokak/guest";
import { STREET_BAR } from "./barsokak/plan";
import type { FxState, Kit, Live } from "./types";

// Kafe sokak's bar seats: a stool at the counter and a high table. Their moves are the house bar's mount and sip with
// the glass brought to the guest; each seat publishes its live state for the bartender and the waiter
// (station/barsokak/service.ts), the way the café tables do.
function seatFx(live: Live) {
  return (st: FxState) => {
    if (live.detached) return;
    TABLE_STATES.set(live.id, st);
    TABLE_CLOCK.time = st.time;
    TABLE_CLOCK.frame = TABLE_CLOCK.now;
  };
}

export const BARSOKAK_KITS: Kit[] = [
  { kind: STREET_BAR.stool, moves: BAR_COUNTER_MOVES, fx: seatFx },
  { kind: STREET_BAR.table, moves: BAR_TABLE_MOVES, fx: seatFx },
];

export const KITS: Kit[] = BARSOKAK_KITS;
