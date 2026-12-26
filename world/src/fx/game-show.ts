import type { ItemFx } from "../anim/actor";
import { animation } from "../anim/animations";
import { GAMEROOM_GEAR } from "../items/gameroom-gear";
import type { TvView } from "../protocol/TvView";
import type { Painter, Show } from "../tv/show";
import type { ScreenSpot } from "./screen";

export const GAME_SCREEN = { kind: "game_console", move: "video_game", channel: "game", demo: "platform", face: -0.096, on: 1.2, off: 0.5 };

export function gameSpot(): ScreenSpot {
  const m = GAMEROOM_GEAR.media;
  const [tw, th] = m.tv;
  return { name: "fx.game", kind: GAME_SCREEN.kind, at: [0, m.height + m.stand + th / 2, GAME_SCREEN.face], w: tw - 2 * m.bezel, h: th - 2 * m.bezel };
}

export function gamePainter(): Promise<Painter> {
  return import("../tv/games").then((m) => m.paintGame);
}

export function gameView(program: string): TvView {
  return { channel: GAME_SCREEN.channel, program, lines: { tr: [], en: [] } };
}

export function gameLit(item: ItemFx): boolean {
  if (item.phase === "loop") return true;
  if (item.phase === "enter") return item.t >= GAME_SCREEN.on;
  if (item.phase === "exit") return !item.cut && item.t < GAME_SCREEN.off;
  return false;
}

function playedFor(item: ItemFx): number | null {
  const a = animation(GAME_SCREEN.move);
  const enter = a.enter ?? 0;
  if (item.phase === "enter") return item.t - GAME_SCREEN.on;
  if (item.phase === "loop") return Math.max(0, enter - GAME_SCREEN.on) + item.cycle * (a.loop ?? 0) + item.t;
  return null;
}

export class GameDirector {
  private key = "";
  private since = 0;

  show(items: readonly ItemFx[] | null, time: number, lang: "tr" | "en", fallback: TvView | null): Show | null {
    const item = items?.find((i) => i.move === GAME_SCREEN.move && i.phase !== "idle") ?? null;
    const view = item ? (item.tv?.channel === GAME_SCREEN.channel ? item.tv : fallback) : null;
    if (!item || !view || !gameLit(item)) {
      this.key = "";
      return null;
    }
    const key = `${view.channel}/${view.program}`;
    const ran = playedFor(item);
    if (ran !== null) this.since = time - ran;
    else if (key !== this.key) this.since = time;
    this.key = key;
    return { channel: view.channel, program: view.program, since: this.since, lines: [], lang };
  }
}
