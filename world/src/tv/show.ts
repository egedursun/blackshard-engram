import type { Raster } from "./raster";

export type Show = { channel: string; program: string; since: number; lines: readonly string[]; lang: "tr" | "en"; zap?: boolean };

export type Painter = (r: Raster, show: Show, t: number) => void;

export function showKey(s: Show | null): string {
  return s ? JSON.stringify([s.channel, s.program, s.since, s.lines, s.lang, !!s.zap]) : "";
}
