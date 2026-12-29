import type { FxState } from "../types";

// The park's live item states, written each frame by the park kits' effects (anim/kits/park.ts) and read by the
// park's venue layers (station/park/*), the way the café's tables publish TABLE_STATES for its robots. A move whose
// props come from a piece the play never names (the kiosk's baskets, the shelf's books, the rack's mats) is only
// live on its destination item, so the layer that draws that piece's movable stock reads the move's state here and
// stops drawing a stock copy at the exact frame the actor's held copy takes over. No scene or station imports, so
// the kits chunk and the station chunk can both use it.
export const PARK_STATES = new Map<string, FxState>();

// The actors' clock as the park's items last saw it, stamped with the layers' frame count: while a park item is live
// this frame, the layers run on exactly the clock the move runs on (also in frozen captures).
export const PARK_CLOCK = { time: 0, frame: -1, now: 0, anim: Number.NaN, live: false };

export function notePark(id: string, st: FxState): void {
  PARK_STATES.set(id, st);
  PARK_CLOCK.time = st.time;
  PARK_CLOCK.frame = PARK_CLOCK.now;
}

// The clock the layers use this frame: the items' while any was live in the frame just drawn, else the layer's own
// animation time. Every park layer calls it with the same animation time in a frame; the first call of a new frame
// closes the items' frame, so several layers agree on one clock.
export function parkTime(animTime: number): number {
  if (animTime !== PARK_CLOCK.anim) {
    PARK_CLOCK.anim = animTime;
    PARK_CLOCK.live = PARK_CLOCK.frame === PARK_CLOCK.now;
    PARK_CLOCK.now++;
  }
  return PARK_CLOCK.live ? PARK_CLOCK.time : animTime;
}
