import wardrobe from "../protocol/wardrobe.json";
import type { Play } from "./play";

export const DRESSING = { swap: wardrobe.dressing.swap_permille / 1000, browse: wardrobe.dressing.browse_beats };

export function swapAt(play: Pick<Play, "move" | "start">, n: number): number {
  return play.start + play.move.enter + (n + DRESSING.swap) * play.move.loop;
}

export function beatsPut(play: Play, time: number): number {
  const beats = play.ctx.dress?.beats.length ?? 0;
  if (!beats || play.move.loop <= 0) return 0;
  if (play.stop !== null && !play.cut && time >= play.stop) return beats;
  const until = play.stop === null ? time : Math.min(time, play.stop);
  let n = 0;
  while (n < beats && swapAt(play, n) <= until) n++;
  return n;
}
