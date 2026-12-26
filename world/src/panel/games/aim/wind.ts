import type { WindView } from "../../../protocol";

export type WindNow = { speed: number; from: number; cross: number };

export function windAt(w: WindView, seconds: number): WindNow {
  let swell = 0;
  for (let i = 0; i < w.periods.length; i++) swell += w.weights[i] * Math.sin((Math.PI * 2 * seconds) / w.periods[i] + w.phases[i]);
  const wobble = w.wobble * Math.sin((Math.PI * 2 * seconds) / (w.periods[1] * 1.7) + w.phases[2]);
  const speed = w.speed * (1 + w.gust * swell);
  const from = (((w.from + wobble) % 360) + 360) % 360;
  return { speed, from, cross: -speed * Math.sin((from * Math.PI) / 180) };
}

export function windClock(w: WindView, receivedAt: number): (now: number) => number {
  return (now) => (w.elapsed + (now - receivedAt)) / 1000;
}
