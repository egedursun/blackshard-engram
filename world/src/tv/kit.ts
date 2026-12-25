import { FONT, fit, text, textWidth, upper } from "./font";
import type { Raster, Rgb } from "./raster";

export type Lang = "tr" | "en";

export type Look = { main: Rgb; accent: Rgb; ink: Rgb; paper: Rgb };

export type Frame = { r: Raster; t: number; lang: Lang; lines: readonly string[]; seed: number };

export const INK: Rgb = [16, 20, 28];
export const WHITE: Rgb = [244, 246, 250];
export const SKIN: Rgb[] = [
  [236, 196, 160],
  [196, 146, 108],
  [140, 96, 66],
  [250, 214, 184],
];
export const HAIR: Rgb[] = [
  [52, 36, 28],
  [120, 74, 40],
  [24, 24, 28],
  [210, 170, 90],
];

export const KIT = { bugH: 9, pad: 2, lowerH: 11, osd: 1.6, title: 3.2, every: 12 };

export function loop(t: number, len: number): number {
  return (((t % len) + len) % len) / len;
}

export function wave(t: number, len: number): number {
  return Math.sin(loop(t, len) * Math.PI * 2);
}

export function mix(a: Rgb, b: Rgb, k: number): Rgb {
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
}

export function hash(n: number): number {
  let x = Math.imul(n ^ 0x9e3779b9, 0x85ebca6b);
  x ^= x >>> 13;
  x = Math.imul(x, 0xc2b2ae35);
  x ^= x >>> 16;
  return (x >>> 0) / 4294967296;
}

export function sky(r: Raster, top: Rgb, bottom: Rgb, h = r.h): void {
  r.vgrad(0, 0, r.w, h, top, bottom);
}

export function stars(r: Raster, n: number, seed: number, drift = 0, h = r.h): void {
  for (let k = 0; k < n; k++) {
    const x = (hash(seed + k) * r.w - drift * (0.3 + hash(seed + k + 99))) % r.w;
    r.set(x < 0 ? x + r.w : x, hash(seed + k + 7) * h, WHITE, 0.4 + 0.6 * hash(seed + k + 3));
  }
}

export function hills(r: Raster, base: number, amp: number, len: number, shift: number, c: Rgb, step = 4): void {
  for (let x = 0; x < r.w; x += step) {
    const u = (x + shift) / len;
    const h = Math.round((Math.sin(u * 2.1) * 0.6 + Math.sin(u * 5.3) * 0.4) * amp);
    r.rect(x, base - h, step, r.h - base + h, c);
  }
}

export function cloud(r: Raster, x: number, y: number, s: number, c: Rgb = WHITE): void {
  r.rect(x, y + s, s * 5, s * 2, c);
  r.rect(x + s, y, s * 2, s, c);
  r.rect(x + s * 3, y + s * 0.5, s, s, c);
}

export function sun(r: Raster, x: number, y: number, rad: number, c: Rgb): void {
  r.disc(x, y, rad, c);
}

export type Pose = "stand" | "walk" | "talk" | "wave" | "sit";

export function person(r: Raster, x: number, y: number, o: { shirt: Rgb; legs?: Rgb; skin?: Rgb; hair?: Rgb; pose?: Pose; t?: number; scale?: number }): void {
  const s = o.scale ?? 1;
  const skin = o.skin ?? SKIN[0];
  const hair = o.hair ?? HAIR[0];
  const legs = o.legs ?? INK;
  const t = o.t ?? 0;
  const pose = o.pose ?? "stand";
  const px = (i: number, j: number, w: number, h: number, c: Rgb) => r.rect(x + i * s, y + j * s, w * s, h * s, c);
  px(1, 0, 3, 1, hair);
  px(1, 1, 3, 2, skin);
  if (pose === "talk" && loop(t, 0.5) < 0.5) px(2, 2, 1, 1, INK);
  px(1, 3, 3, 3, o.shirt);
  const swing = pose === "walk" ? (loop(t, 0.6) < 0.5 ? 1 : -1) : 0;
  const arm = pose === "wave" ? (loop(t, 0.6) < 0.5 ? -2 : -1) : pose === "talk" ? (loop(t, 1.1) < 0.5 ? 0 : -1) : 0;
  px(0, 3 + Math.max(arm, -2), 1, 2, o.shirt);
  px(4, 3 + (pose === "wave" ? arm : 0), 1, 2, o.shirt);
  if (pose === "sit") {
    px(1, 6, 4, 1, legs);
    px(4, 7, 1, 2, legs);
    return;
  }
  px(1, 6, 1, 3, legs);
  px(3, 6, 1, 3, legs);
  if (swing !== 0) {
    px(swing > 0 ? 0 : 1, 8, 1, 1, legs);
    px(swing > 0 ? 4 : 3, 8, 1, 1, legs);
  }
}

export function bug(f: Frame, name: string, look: Look, live = false): void {
  const s = upper(name, f.lang);
  const w = textWidth(s) + KIT.pad * 2 + 3;
  f.r.rect(KIT.pad, KIT.pad, w, KIT.bugH, look.main);
  f.r.rect(KIT.pad, KIT.pad, 2, KIT.bugH, look.accent);
  text(f.r, KIT.pad + 4, KIT.pad + 2, s, look.paper);
  if (!live) return;
  const tag = upper(f.lang === "tr" ? "Canlı" : "Live", f.lang);
  const x = f.r.w - KIT.pad - textWidth(tag) - 4;
  f.r.rect(x, KIT.pad, textWidth(tag) + 4, KIT.bugH, look.accent);
  if (loop(f.t, 1.2) < 0.7) f.r.disc(x - 3, KIT.pad + KIT.bugH / 2, 1.5, look.accent);
  text(f.r, x + 2, KIT.pad + 2, tag, look.paper);
}

export function lower(f: Frame, title: string, look: Look, since: number, top = false): void {
  const shown = since < KIT.title || loop(since, KIT.every) * KIT.every < KIT.title;
  if (!shown) return;
  const s = fit(upper(title, f.lang), f.r.w - 16);
  const y = top ? KIT.pad * 2 + KIT.bugH : f.r.h - KIT.lowerH - 4;
  const w = Math.min(f.r.w - 8, textWidth(s) + 8);
  f.r.rect(4, y, w, KIT.lowerH, look.ink, 0.88);
  f.r.rect(4, y, w, 1, look.accent);
  text(f.r, 8, y + 3, s, look.paper);
}

export function ticker(f: Frame, items: readonly string[], look: Look, speed = 14): void {
  if (!items.length) return;
  const y = f.r.h - FONT.line - 1;
  f.r.rect(0, y - 1, f.r.w, FONT.line + 1, look.accent);
  const s = items.map((x) => upper(x, f.lang)).join("  •  ");
  const full = textWidth(s) + 24;
  const off = (f.t * speed) % full;
  text(f.r, f.r.w - off, y + 1, s, look.paper);
  text(f.r, f.r.w - off + full, y + 1, s, look.paper);
}

export function card(f: Frame, x: number, y: number, w: number, h: number, look: Look): void {
  f.r.rect(x, y, w, h, look.ink, 0.9);
  f.r.rect(x, y, w, 1, look.accent);
}

export function bubble(r: Raster, x: number, y: number, w: number, c: Rgb = WHITE): void {
  r.rect(x, y, w, 5, c);
  r.rect(x + 1, y + 5, 1, 1, c);
  for (let k = 0; k < w - 4; k += 3) r.rect(x + 2 + k, y + 2, 2, 1, INK);
}
