import { monotonic } from "./clock";

// The sandcastle the server keeps (protocol CastleView: the place, when the build ended, until when it stands, and how
// long the build ran past its enter), set by the live state from the snapshot and the `plaj` event; null when there is
// none. The beach's stock layer (station/plaj/stock.ts) draws it. It lives here, outside the kits and the station, so
// the live state (startup) can set it without loading either chunk.
export type PlajCastle = { item: string; built_at: number; until: number; ran_ms: number; loop_ms: number };

// `now` reads the server's clock (the live state hands it its ServerClock), so `until` (the server's wall clock) is
// compared on the server's clock: plajNow(). Until the live state sets it, the screen's own monotonic clock.
export const PLAJ_CASTLE: { view: PlajCastle | null; now: () => number } = { view: null, now: monotonic };

export function setPlajCastle(view: PlajCastle | null, now?: () => number): void {
  PLAJ_CASTLE.view = view;
  if (now) PLAJ_CASTLE.now = now;
}

/// The server's wall clock now, as best this screen knows it.
export function plajNow(): number {
  return PLAJ_CASTLE.now();
}
