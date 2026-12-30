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

// A level drawn with a vessel's stepped level props (`kindAt(level)` names the prop for a level, in `steps` steps):
// the two props on either side of the level cross-faded by where the level lies between them, so a sip lowers the
// drink without a prop popping on or off (the snaps gate's prop rule). On a step exactly, that one prop, whole.
// The pair is linked (`blend`), and the screen draws it as one vessel with one drink surface at the level
// (fx/held.ts): two props faded over each other showed the cup see-through and two surfaces.
export type LevelProp = { kind: string; opacity: number; blend?: { kind: string; w: number } };

export function levelProps(level: number, steps: number, kindAt: (level: number) => string): LevelProp[] {
  const x = Math.max(0, Math.min(steps, level * steps));
  const lo = Math.floor(x + 1e-9);
  const w = x - lo;
  const a = kindAt(lo / steps);
  if (w < 1e-3) return [{ kind: a, opacity: 1 }];
  const b = kindAt(Math.min(steps, lo + 1) / steps);
  if (a === b) return [{ kind: a, opacity: 1 }];
  return [
    { kind: a, opacity: 1 - w, blend: { kind: b, w } },
    { kind: b, opacity: w, blend: { kind: a, w: 1 - w } },
  ];
}
