import type { ItemFx } from "../anim/actor";
import { TV_KIND, TV_TIMES } from "../items/tv";
import type { TvView } from "../protocol/TvView";
import type { Show } from "../tv/show";

export type TvPhase = "off" | "zap" | "on";

export function tvPhase(phase: ItemFx["phase"], t: number, cut: boolean): TvPhase {
  if (phase === "loop") return "on";
  if (phase === "enter") return t < TV_TIMES.on ? "off" : t < TV_TIMES.zap ? "zap" : "on";
  if (phase === "exit") return cut || t >= TV_TIMES.off ? "off" : "on";
  return "off";
}

function watchedFor(item: ItemFx, phase: TvPhase): number | null {
  if (item.phase === "enter") return item.t - (phase === "zap" ? TV_TIMES.on : TV_TIMES.zap);
  if (item.phase === "loop") return TV_TIMES.enter - TV_TIMES.zap + item.cycle * TV_TIMES.loop + item.t;
  return null;
}

export class TvDirector {
  private key = "";
  private since = 0;

  show(items: readonly ItemFx[] | null, time: number, lang: "tr" | "en", fallback: TvView | null): Show | null {
    const item = items?.find((i) => i.move === TV_KIND && i.phase !== "idle") ?? null;
    if (!item) {
      this.key = "";
      return null;
    }
    const phase = tvPhase(item.phase, item.t, item.cut);
    const view = item.tv ?? fallback;
    if (phase === "off" || !view) {
      this.key = "";
      return null;
    }
    const key = `${view.channel}/${view.program}/${phase}`;
    const ran = watchedFor(item, phase);
    if (ran !== null) this.since = time - ran;
    else if (key !== this.key) this.since = time;
    this.key = key;
    return { channel: view.channel, program: view.program, since: this.since, lines: view.lines[lang], lang, zap: phase === "zap" };
  }
}
