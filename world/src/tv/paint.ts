import { text, textWidth } from "./font";
import { CHANNELS, channel, program } from "./channels";
import { KIT, INK, bug, hash, lower, type Frame } from "./kit";
import { LOOKS, PROGRAMS } from "./programs";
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
  snow: 0.22,
  zap: 7,
};

export function testCard(r: Raster, t: number): void {
  const n = CARD.bars.length;
  const bw = Math.ceil(r.w / n);
  const top = Math.round(r.h * 0.68);
  CARD.bars.forEach((c, k) => r.rect(k * bw, 0, bw, top, c));
  r.rect(0, top, r.w, r.h - top, CARD.ink);
  const x = ((t / CARD.sweep) % 1) * (r.w - CARD.block);
  r.rect(x, top + (r.h - top - CARD.block) / 2, CARD.block, CARD.block, CARD.bars[0]);
}

function snow(r: Raster, t: number): void {
  const seed = Math.floor(t * 30) * 7919;
  for (let y = 0; y < r.h; y++)
    for (let x = 0; x < r.w; x++) {
      const v = 40 + hash(seed + y * r.w + x) * 200;
      r.set(x, y, [v, v, v]);
    }
}

function osd(f: Frame, number: number, look: { accent: Rgb }): void {
  const s = String(number).padStart(2, "0");
  const w = textWidth(s, 2) + 6;
  const x = f.r.w - w - KIT.pad;
  f.r.rect(x, KIT.pad + 12, w, 14, INK, 0.75);
  text(f.r, x + 3, KIT.pad + 14, s, look.accent, 2);
}

export function paint(r: Raster, show: Show, t: number): void {
  const base = channel(show.channel);
  const c = show.zap && base ? CHANNELS[(base.number - 1 + CARD.zap) % CHANNELS.length] : base;
  const p = (show.zap ? undefined : program(c, show.program)) ?? c?.programs[0];
  const lines = show.zap ? [] : show.lines;
  const draw = p ? PROGRAMS[p.id] : undefined;
  if (!c || !p || !draw) {
    testCard(r, t);
    return;
  }
  if (t < CARD.snow) {
    snow(r, t);
    return;
  }
  const look = LOOKS[c.id];
  const f: Frame = { r, t, lang: show.lang, lines, seed: c.number * 101 + p.id.length };
  draw(f);
  bug(f, c.name[show.lang], look, c.id === "haber" || (c.id === "spor" && p.id === "mac_gunu"));
  lower(f, p.name[show.lang], look, t, c.id === "haber");
  if (t < KIT.osd) osd(f, c.number, look);
}
