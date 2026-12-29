// The sandcastle the server keeps (protocol CastleView: the place, when the build ended, until when it stands, and how
// long the build ran past its enter), set by the live state from the snapshot and the `plaj` event; null when there is
// none. The beach's stock layer (station/plaj/stock.ts) draws it. It lives here, outside the kits and the station, so
// the live state (startup) can set it without loading either chunk.
export type PlajCastle = { item: string; built_at: number; until: number; ran_ms: number; loop_ms: number };

// `skew` is the server's clock less this screen's (Date.now()), as the live clock last measured it, so `until` (the
// server's wall clock) is compared on the server's clock: plajNow().
export const PLAJ_CASTLE: { view: PlajCastle | null; skew: number } = { view: null, skew: 0 };

export function setPlajCastle(view: PlajCastle | null, skew = 0): void {
  PLAJ_CASTLE.view = view;
  PLAJ_CASTLE.skew = skew;
}

/// The server's wall clock now, as best this screen knows it.
export function plajNow(): number {
  return Date.now() + PLAJ_CASTLE.skew;
}
