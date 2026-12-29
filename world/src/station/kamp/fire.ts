// The campfire's state on the screen, from the server's camp view (protocol CampView): when the engram lit it, when
// it starts to die down after the engram has left the camp, and when it is out. The flame grows from the match over
// GROW seconds; from `dim_at` it falls to embers by the midpoint to `out_at`, and the embers fade out by `out_at`.
// Times are server milliseconds; the screen reads them against its server clock.

export type CampFire = { lit_at: number | null; dim_at: number | null; out_at: number | null };
export type FireShown = { flame: number; ember: number };

export const FIRE = { grow: 8, catch: 0.15 };

export const CAMP: { view: CampFire | null; now: () => number; still: FireShown | null } = { view: null, now: () => Date.now(), still: null };

const smooth = (k: number) => {
  const x = Math.max(0, Math.min(1, k));
  return x * x * (3 - 2 * x);
};

export function fireOf(v: CampFire | null, now: number): FireShown {
  if (!v || v.lit_at === null || now < v.lit_at) return { flame: 0, ember: 0 };
  if (v.out_at !== null && now >= v.out_at) return { flame: 0, ember: 0 };
  const grow = (now - v.lit_at) / 1000 / FIRE.grow;
  // The kindling catches first, then the lay: a small flame that rises to the full fire.
  const up = FIRE.catch + (1 - FIRE.catch) * smooth(grow);
  if (v.dim_at === null || now < v.dim_at || v.out_at === null) return { flame: grow <= 0 ? 0 : up, ember: smooth(grow * 2) };
  const mid = (v.dim_at + v.out_at) / 2;
  const flame = up * (1 - smooth((now - v.dim_at) / Math.max(1, mid - v.dim_at)));
  const ember = now < mid ? 1 : 1 - smooth((now - mid) / Math.max(1, v.out_at - mid));
  return { flame, ember };
}

export function fireAt(now: number): FireShown {
  return CAMP.still ?? fireOf(CAMP.view, now);
}

// `?fire=lit` (or `embers`) on the URL shows the fire that way in a still, without a server.
export function fireParam(search: string): FireShown | null {
  const v = new URLSearchParams(search).get("fire");
  if (v === "lit") return { flame: 1, ember: 1 };
  if (v === "embers") return { flame: 0, ember: 1 };
  return null;
}
