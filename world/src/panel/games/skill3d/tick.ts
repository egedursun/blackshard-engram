import { playCue } from "./sound";
import { TICK } from "./rules";

export function meterTicker(play: (rate: number) => void = (rate) => void playCue(TICK.id, { gain: TICK.gain, rate })): (v: number) => boolean {
  let last = 0;
  return (v) => {
    const k = Math.max(0, Math.min(1, v));
    const step = Math.floor(k * TICK.steps + 1e-9);
    if (k <= 0 || step < last) {
      last = step;
      return false;
    }
    if (step === last) return false;
    last = step;
    play(1 + k * TICK.rise);
    return true;
  };
}
