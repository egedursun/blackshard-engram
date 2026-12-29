import type { FxState } from "../types";

// The beach's live item states, written each frame by the beach kits' effects (anim/kits/plaj/moves.ts), the way the
// café's tables publish TABLE_STATES for its robots: keyed by the item's live id, the whole FxState as the move
// played it. The beach's venue layers read them: the buffet's robot (the lounger orders), and the stock layer
// (station/plaj/stock.ts), which stops drawing a shelf's, rack's or basket's copy at the exact frame the actor's held
// copy takes over, and draws the castle a build leaves. No scene or station imports, so the kits chunk and the
// station chunk can both use it.
export const PLAJ_STATES = new Map<string, FxState>();

// The actors' clock as the beach's items last saw it, stamped with the layers' frame count (as kafe.ts stamps
// TABLE_CLOCK): while a beach item is live this frame, the layers run on exactly the clock the move runs on.
export const PLAJ_CLOCK = { time: 0, frame: -1, now: 0 };

export function notePlaj(id: string, st: FxState): void {
  PLAJ_STATES.set(id, st);
  PLAJ_CLOCK.time = st.time;
  PLAJ_CLOCK.frame = PLAJ_CLOCK.now;
}

// The sandcastle's state is live/plaj-castle.ts, outside the kits, so the live state can set it at startup.
export { PLAJ_CASTLE, plajNow, setPlajCastle, type PlajCastle } from "../../../live/plaj-castle";
