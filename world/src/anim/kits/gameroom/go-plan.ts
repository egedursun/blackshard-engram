import { hoshiOf } from "../../../items/go";

export const GO_PLAY = {
  think: 1.6,
  move: 2.0,
  wait: 1.6,
  enterStep: 0.6,
  beckon: 1.0,
  sit: 1.2,
  rise: 0.75,
  aside: 0.9,
  back: 0.65,
  windows: [1.6, 5.2] as const,
  pace: { 9: 3, 13: 2, 19: 1 } as Record<number, number>,
  fill: 0.62,
  near: 2,
  tries: 10,
};

export const GO_ENTER = GO_PLAY.enterStep + GO_PLAY.beckon + GO_PLAY.sit;
export const GO_LOOP = GO_PLAY.think + GO_PLAY.move + GO_PLAY.think + GO_PLAY.move + GO_PLAY.wait;
export const GO_EXIT = GO_PLAY.rise + GO_PLAY.aside + GO_PLAY.back;
export const GO_GAME_ENTER = GO_ENTER + GO_PLAY.think;
export const GO_GAME_LOOP = 4.0;

export type GoSide = "engram" | "robot";

export function sizeOf(cells: number): number {
  const n = Math.round(Math.sqrt(cells));
  return n * n === cells && [9, 13, 19].includes(n) ? n : 19;
}

export function paceOf(size: number): number {
  return GO_PLAY.pace[size] ?? 1;
}

export function placing(size: number, cycle: number): boolean {
  return cycle % paceOf(size) === 0;
}

function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const plans = new Map<string, number[]>();

export function goSequence(size: number, seed: number): number[] {
  const key = `${size}:${seed}`;
  const hit = plans.get(key);
  if (hit) return hit;
  const next = rng(seed * 2654435761 + size);
  const cap = Math.floor(size * size * GO_PLAY.fill);
  const taken = new Set<number>();
  const out: number[] = [];
  const corners = hoshiOf(size).filter((p) => {
    const r = Math.floor(p / size);
    const c = p % size;
    return r !== (size - 1) / 2 && c !== (size - 1) / 2;
  });
  for (let i = corners.length - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1));
    [corners[i], corners[j]] = [corners[j], corners[i]];
  }
  const free = (p: number) => p >= 0 && p < size * size && !taken.has(p);
  while (out.length < cap) {
    let p = -1;
    if (out.length < corners.length) p = corners[out.length];
    for (let k = 0; k < GO_PLAY.tries && !free(p); k++) {
      const recent = out.slice(-6);
      const base = recent[Math.floor(next() * recent.length)] ?? Math.floor(next() * size * size);
      const r = Math.floor(base / size) + Math.round((next() * 2 - 1) * GO_PLAY.near);
      const c = (base % size) + Math.round((next() * 2 - 1) * GO_PLAY.near);
      p = r >= 0 && r < size && c >= 0 && c < size ? r * size + c : -1;
    }
    if (!free(p)) {
      const start = Math.floor(next() * size * size);
      for (let k = 0; k < size * size && !free(p); k++) p = (start + k) % (size * size);
    }
    if (!free(p)) break;
    taken.add(p);
    out.push(p);
  }
  plans.set(key, out);
  return out;
}

export function seedOf(started: number | undefined): number {
  return Math.round((started ?? 0) / 60);
}

export function stonesAt(size: number, cycle: number, t: number, drop: number): number {
  const pace = paceOf(size);
  const before = 2 * Math.ceil(cycle / pace);
  if (!placing(size, cycle)) return before;
  const done = GO_PLAY.windows.filter((w) => t >= w + drop * GO_PLAY.move).length;
  return before + done;
}

export function windowAt(size: number, cycle: number, t: number): { k: number; index: number } | null {
  if (!placing(size, cycle)) return null;
  for (let i = 0; i < GO_PLAY.windows.length; i++) {
    const w = GO_PLAY.windows[i];
    if (t >= w && t < w + GO_PLAY.move) return { k: (t - w) / GO_PLAY.move, index: i };
  }
  return null;
}
