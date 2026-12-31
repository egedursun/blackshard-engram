import { monotonic } from "./clock";

// The camp's fire as the server tells it (CampView), kept apart from the station chunk so the live state can note it
// at startup without loading the camp; the camp scene reads it (station/kamp/fire.ts). Times are server milliseconds,
// `now` reads the screen's server clock (main.ts sets it; before that, the screen's own monotonic clock).
export type CampFire = { lit_at: number | null; dim_at: number | null; out_at: number | null };

export const CAMP: { view: CampFire | null; now: () => number } = { view: null, now: monotonic };

export function noteCamp(v: { lit_at?: number | null; dim_at?: number | null; out_at?: number | null } | null | undefined): void {
  CAMP.view = v ? { lit_at: v.lit_at ?? null, dim_at: v.dim_at ?? null, out_at: v.out_at ?? null } : null;
}
