import catalog from "../../assets/games.json";
import { loop, type Frame } from "./kit";
import type { Raster } from "./raster";
import type { Show } from "./show";
import { BLACK, bar, ease, span } from "./games/kit";
import { RUNNERS, type Paint } from "./games/run";
import { PLAYERS } from "./games/play";
import { THINKERS } from "./games/think";
import { GAME_TONES } from "./games/tones";

export const GAME = { channel: "game", boot: 1.4, fade: 0.35, fallback: "platform" };

export const GAME_IDS: readonly string[] = catalog.genres.map((g) => g.id);

export const GAMES: Record<string, Paint> = { ...RUNNERS, ...THINKERS, ...PLAYERS };

function boot(r: Raster, t: number): void {
  const T = GAME_TONES.boot;
  r.clear(T.back);
  const k = span(t, 0.1, GAME.boot - GAME.fade);
  const glow = ease(span(t, 0, 0.5)) * (1 - span(t, GAME.boot - GAME.fade, GAME.boot));
  for (let d = 14; d > 0; d -= 2) r.disc(64, 32, d, T.glow, (glow * 0.18 * (15 - d)) / 14);
  r.disc(64, 32, 4 + 2 * Math.sin(t * 6), T.bar, glow);
  bar(r, 40, 50, 48, 2, ease(k), T.bar, BLACK);
  for (let i = 0; i < 3; i++) if (loop(t + i * 0.15, 0.6) < 0.5) r.rect(58 + i * 5, 56, 2, 2, T.bar, glow);
}

export function paintGame(r: Raster, show: Show, t: number): void {
  if (t < GAME.boot) {
    boot(r, t);
    return;
  }
  const draw = GAMES[show.program] ?? GAMES[GAME.fallback];
  const f: Frame = { r, t, lang: show.lang, lines: [], seed: show.program.length };
  draw(f);
  if (t < GAME.boot + GAME.fade) r.rect(0, 0, r.w, r.h, GAME_TONES.boot.back, 1 - span(t, GAME.boot, GAME.boot + GAME.fade));
}
