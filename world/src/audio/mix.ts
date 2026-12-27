import { CATEGORIES, HEARING, MIX, MIX_KEY, MUSIC_KEY, MUSIC_PREFS, OCCLUSION, REACH, type Category } from "./rules";

export type Mix = { master: number; levels: Record<Category, number> };

export type MusicPrefs = { ambient: boolean; background: boolean };

export type Point = { x: number; z: number };

export type Listener = Point & { width: number; room: string | null };

export type Placement = Point & { room: string | null };

export type Shape = { floor: number; cutoff: number; reach?: number; walled?: boolean };

export type Heard = { gain: number; cutoff: number; pan: number; occluded: boolean };

type Store = Pick<Storage, "getItem" | "setItem">;

function level(v: unknown, fallback: number): number {
  const n = typeof v === "number" ? v : Number.NaN;
  return Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : fallback;
}

export function startLevel(category: Category): number {
  return MIX.start[category] ?? MIX.category;
}

export function defaultMix(): Mix {
  return { master: MIX.master, levels: Object.fromEntries(CATEGORIES.map((c) => [c, startLevel(c)])) as Record<Category, number> };
}

export function defaultMusic(): MusicPrefs {
  return { ...MUSIC_PREFS };
}

export function readMusic(store: Store | null): MusicPrefs {
  const base = defaultMusic();
  let raw: unknown = null;
  try {
    raw = JSON.parse(store?.getItem(MUSIC_KEY) ?? "null");
  } catch {
    raw = null;
  }
  if (!raw || typeof raw !== "object") return base;
  const given = raw as Record<string, unknown>;
  return {
    ambient: typeof given.ambient === "boolean" ? given.ambient : base.ambient,
    background: typeof given.background === "boolean" ? given.background : base.background,
  };
}

export function writeMusic(store: Store | null, prefs: MusicPrefs): void {
  try {
    store?.setItem(MUSIC_KEY, JSON.stringify(prefs));
  } catch {
    return;
  }
}

export function readMix(store: Store | null): Mix {
  const base = defaultMix();
  let raw: unknown = null;
  try {
    raw = JSON.parse(store?.getItem(MIX_KEY) ?? "null");
  } catch {
    raw = null;
  }
  if (!raw || typeof raw !== "object") return base;
  const given = raw as { master?: unknown; levels?: Record<string, unknown> };
  const levels = { ...base.levels };
  for (const c of CATEGORIES) levels[c] = level(given.levels?.[c], base.levels[c]);
  return { master: level(given.master, base.master), levels };
}

export function writeMix(store: Store | null, mix: Mix): void {
  try {
    store?.setItem(MIX_KEY, JSON.stringify(mix));
  } catch {
    return;
  }
}

export function hearingDistance(listener: Listener, at: Point): number {
  const lift = Math.max(0, listener.width - HEARING.nearWidth) * HEARING.liftPerWidth;
  return Math.hypot(at.x - listener.x, at.z - listener.z, lift);
}

export function falloff(distance: number): number {
  if (distance <= HEARING.ref) return 1;
  return HEARING.ref / (HEARING.ref + HEARING.rolloff * (distance - HEARING.ref));
}

export function occludedBetween(listener: Listener, at: Placement, walled = false): boolean {
  if (walled) return listener.room !== at.room;
  return listener.room !== null && at.room !== null && listener.room !== at.room;
}

export function within(distance: number, reach: number | undefined): number {
  if (reach === undefined) return 1;
  const from = reach * REACH.fadeFrom;
  if (distance <= from) return 1;
  if (distance >= reach) return 0;
  const k = (reach - distance) / (reach - from);
  return k * k * (3 - 2 * k);
}

export function panOf(listener: Listener, at: Point): number {
  const right = ((at.x - listener.x) - (at.z - listener.z)) / Math.SQRT2;
  return Math.max(-1, Math.min(1, right / HEARING.panSpan)) * HEARING.panMax;
}

export function hear(listener: Listener, at: Placement, shape: Shape): Heard {
  const occluded = occludedBetween(listener, at, shape.walled);
  const distance = hearingDistance(listener, at);
  const wall = occluded ? (shape.walled ? OCCLUSION.walled : OCCLUSION.gain) : 1;
  const raw = falloff(distance) * wall * within(distance, shape.reach);
  return {
    gain: Math.min(1, Math.max(shape.floor, raw)),
    cutoff: occluded ? shape.cutoff : OCCLUSION.open,
    pan: panOf(listener, at),
    occluded,
  };
}
