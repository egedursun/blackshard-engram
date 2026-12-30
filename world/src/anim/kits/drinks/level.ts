// How much drink is left as it is sipped, for every drink sipped in cycles (the house's drinks, the café's and the
// restaurant's guests, the beach's): each sip takes a fifth of the glass, down to a last tenth, so after four sips the
// glass is near empty (tests/anim/vessels.test.ts: a sip lowers the level, and the drink ends near empty).
// The level is a pure function of the cycle and the time in it, so it matches at every segment boundary and on
// catch-up (#601): the level at the end of one cycle is the level at the start of the next.
export const DRINK_SIP = { per: 0.2, low: 0.1 };

// The level before sip `n` (0: full).
export function beforeSip(n: number): number {
  return Math.max(DRINK_SIP.low, 1 - DRINK_SIP.per * n);
}

// The level `k` (0..1) of the way through the sip of cycle `cycle`.
export function sipLevel(cycle: number, k: number): number {
  const a = beforeSip(cycle);
  return a + (beforeSip(cycle + 1) - a) * Math.max(0, Math.min(1, k));
}
