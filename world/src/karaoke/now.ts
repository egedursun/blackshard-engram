import type { KaraokeView } from "../protocol/KaraokeView";

let current: KaraokeView | null = null;
const listeners = new Set<() => void>();

export function karaokeNow(): KaraokeView | null {
  return current;
}

export function setKaraoke(view: KaraokeView | null): void {
  if (current === view) return;
  current = view;
  for (const fn of listeners) fn();
}

export function onKaraoke(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function karaokeUrl(id: string): string {
  return `/api/karaoke/${encodeURIComponent(id)}`;
}

export function songUrl(id: string): string {
  return `/api/made/file/${encodeURIComponent(id)}?ext=mp3`;
}

export async function fetchKaraoke(id: string, fetcher: typeof fetch = (i, init) => fetch(i, init)): Promise<KaraokeView | null> {
  try {
    const r = await fetcher(karaokeUrl(id), { credentials: "same-origin", cache: "no-store" });
    if (!r.ok) return null;
    return (await r.json()) as KaraokeView;
  } catch {
    return null;
  }
}
