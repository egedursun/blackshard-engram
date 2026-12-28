import { playerTracks, trackById, type Track } from "../music/catalogue";
import { DANCE } from "./rules";

export type Song = { id: string; bpm: number; beat: number; start: number; end: number };

export type Window = { song: number; from: number; to: number };

export type Plan = { kind: string; songs: Song[]; centre: Window[]; barre: Window | null; barreEnd: number; ready: number };

export function folded(bpm: number): number {
  const [lo, hi] = DANCE.fold;
  if (!(Number.isFinite(bpm) && bpm > 0)) return DANCE.fallback;
  let b = bpm;
  while (b < lo) b *= 2;
  while (b >= hi) b /= 2;
  return b;
}

export function bpmOf(t: Pick<Track, "bpm"> | null | undefined): number {
  return t?.bpm === undefined ? DANCE.fallback : folded(t.bpm);
}

export function beatOf(t: Pick<Track, "bpm" | "beat"> | null | undefined): number {
  const period = 60 / bpmOf(t);
  const b = t?.beat ?? 0;
  return ((b % period) + period) % period;
}

export function band(bpm: number): number {
  let best: number = DANCE.fallback;
  for (const b of DANCE.bands) if (Math.abs(bpm / b - 1) < Math.abs(bpm / best - 1)) best = b;
  return best;
}

export function rate(bpm: number): number {
  return bpm / band(bpm);
}

export function chain(first: string | null | undefined): Track[] {
  const head = trackById(first);
  if (!head || head.genre === null) return [];
  const same = playerTracks(head.genre);
  const at = Math.max(0, same.findIndex((t) => t.id === head.id));
  return [head, ...same.slice(at + 1), ...same.slice(0, at)];
}

export function songsOf(first: string | null | undefined): Song[] {
  const list = chain(first);
  if (!list.length) return [{ id: "", bpm: DANCE.fallback, beat: 0, start: DANCE.song, end: Infinity }];
  let at = DANCE.song;
  return list.map((t) => {
    const s = { id: t.id, bpm: bpmOf(t), beat: beatOf(t), start: at, end: at + t.seconds };
    at += t.seconds;
    return s;
  });
}

export function songAt(songs: Song[], time: number): number {
  for (let k = songs.length - 1; k >= 0; k--) if (time >= songs[k].start) return k;
  return 0;
}

export function playedBy(first: string | null | undefined, time: number): string[] {
  return songsOf(first)
    .filter((s) => s.id && s.start <= time)
    .map((s) => s.id);
}

export function beatsAt(s: Song, time: number): number {
  return ((time - s.start - s.beat) * s.bpm) / 60;
}

export function timeOf(s: Song, beat: number): number {
  return s.start + s.beat + (beat * 60) / s.bpm;
}

export function nextBoundary(s: Song, after: number): number {
  return Math.max(0, Math.ceil(beatsAt(s, after) / DANCE.block - 1e-9)) * DANCE.block;
}

export function lastBoundary(s: Song, before: number): number {
  return Math.floor(beatsAt(s, before) / DANCE.block + 1e-9) * DANCE.block;
}

export function centreWindows(songs: Song[], ready: number): Window[] {
  const out: Window[] = [];
  songs.forEach((s, k) => {
    const lead = s.start + (DANCE.lead * 60) / s.bpm;
    const from = nextBoundary(s, Math.max(ready, lead));
    const to = Number.isFinite(s.end) ? lastBoundary(s, s.end - DANCE.tail) : Infinity;
    if (to - from >= DANCE.block) out.push({ song: k, from, to });
  });
  return out;
}

export function barreWindow(songs: Song[]): Window {
  const s = songs[0];
  const from = nextBoundary(s, Math.max(DANCE.settle, s.start + (DANCE.lead * 60) / s.bpm));
  const sets = Math.max(1, Math.floor(((DANCE.barreBy - timeOf(s, from)) * s.bpm) / 60 / DANCE.barreSet + 1e-9));
  return { song: 0, from, to: from + sets * DANCE.barreSet };
}

export function planOf(kind: string, first: string | null | undefined): Plan {
  const songs = songsOf(first);
  if (kind === DANCE.practice) {
    const barre = barreWindow(songs);
    const barreEnd = timeOf(songs[0], barre.to);
    const ready = barreEnd + DANCE.centreWalk + DANCE.ready;
    return { kind, songs, barre, barreEnd, ready, centre: centreWindows(songs, ready) };
  }
  const ready = DANCE.settle;
  return { kind, songs, barre: null, barreEnd: 0, ready, centre: centreWindows(songs, ready) };
}

export function stopIndex(kind: string, first: string | null | undefined, time: number): number {
  if (kind !== DANCE.practice) return 0;
  return time < planOf(kind, first).barreEnd + DANCE.centreWalk / 2 ? 0 : 1;
}

export type Beat = { window: Window | null; song: Song; beat: number; local: number; phrase: number; env: number };

export function beatIn(plan: Plan, windows: Window[], time: number): Beat {
  const k = songAt(plan.songs, time);
  const song = plan.songs[k];
  const beat = beatsAt(song, time);
  const w = windows.find((x) => x.song === k && beat >= x.from && beat < x.to) ?? null;
  if (!w) return { window: null, song, beat, local: 0, phrase: 0, env: 0 };
  const local = beat - w.from;
  const up = Math.min(1, local / DANCE.ramp);
  const down = Number.isFinite(w.to) ? Math.min(1, (w.to - beat) / DANCE.ramp) : 1;
  return { window: w, song, beat, local, phrase: local % DANCE.phrase, env: Math.max(0, Math.min(up, down)) };
}

const plans = new Map<string, Plan>();

export function plan(kind: string, first: string | null | undefined): Plan {
  const key = `${kind}|${first ?? ""}`;
  let p = plans.get(key);
  if (!p) {
    p = planOf(kind, first);
    if (plans.size > 64) plans.clear();
    plans.set(key, p);
  }
  return p;
}
