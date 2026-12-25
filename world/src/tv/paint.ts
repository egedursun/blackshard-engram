import type { Raster, Rgb } from "./raster";
import type { Show } from "./show";

export const CARD = {
  bars: [
    [236, 236, 236],
    [236, 220, 60],
    [60, 210, 220],
    [70, 200, 90],
    [210, 70, 200],
    [220, 70, 60],
    [60, 80, 210],
  ] as Rgb[],
  ink: [18, 22, 30] as Rgb,
  sweep: 3.2,
  block: 6,
};

export function paint(r: Raster, _show: Show, t: number): void {
  const n = CARD.bars.length;
  const bw = Math.ceil(r.w / n);
  const top = Math.round(r.h * 0.68);
  CARD.bars.forEach((c, k) => r.rect(k * bw, 0, bw, top, c));
  r.rect(0, top, r.w, r.h - top, CARD.ink);
  const x = ((t / CARD.sweep) % 1) * (r.w - CARD.block);
  r.rect(x, top + (r.h - top - CARD.block) / 2, CARD.block, CARD.block, CARD.bars[0]);
}
