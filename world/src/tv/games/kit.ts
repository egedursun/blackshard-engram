import { hash, mix } from "../kit";
import { Raster, type Rgb } from "../raster";

export const BLACK: Rgb = [8, 9, 14];
export const LIGHT: Rgb = [250, 250, 252];

export function clamp01(k: number): number {
  return k < 0 ? 0 : k > 1 ? 1 : k;
}

export function ease(k: number): number {
  const u = clamp01(k);
  return u * u * (3 - 2 * u);
}

export function span(t: number, a: number, b: number): number {
  return clamp01((t - a) / (b - a));
}

export function line(r: Raster, x0: number, y0: number, x1: number, y1: number, c: Rgb, a = 1): void {
  const n = Math.max(1, Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0))));
  for (let k = 0; k <= n; k++) r.set(x0 + ((x1 - x0) * k) / n, y0 + ((y1 - y0) * k) / n, c, a);
}

export function frame(r: Raster, x: number, y: number, w: number, h: number, c: Rgb, a = 1): void {
  r.rect(x, y, w, 1, c, a);
  r.rect(x, y + h - 1, w, 1, c, a);
  r.rect(x, y + 1, 1, h - 2, c, a);
  r.rect(x + w - 1, y + 1, 1, h - 2, c, a);
}

export function panel(r: Raster, x: number, y: number, w: number, h: number, fill: Rgb, edge: Rgb, a = 0.85): void {
  r.rect(x + 1, y + 1, w - 2, h - 2, fill, a);
  frame(r, x, y, w, h, edge);
}

export function bar(r: Raster, x: number, y: number, w: number, h: number, k: number, fill: Rgb, back: Rgb = BLACK, trail?: { k: number; c: Rgb }): void {
  r.rect(x - 1, y - 1, w + 2, h + 2, back, 0.9);
  r.rect(x, y, w, h, mix(back, fill, 0.18));
  if (trail && trail.k > k) r.rect(x, y, Math.round(w * clamp01(trail.k)), h, trail.c);
  const fw = Math.round(w * clamp01(k));
  r.rect(x, y, fw, h, fill);
  if (h > 1) r.rect(x, y, fw, 1, mix(fill, LIGHT, 0.45));
}

export function rbar(r: Raster, x: number, y: number, w: number, h: number, k: number, fill: Rgb, back: Rgb = BLACK, trail?: { k: number; c: Rgb }): void {
  r.rect(x - 1, y - 1, w + 2, h + 2, back, 0.9);
  r.rect(x, y, w, h, mix(back, fill, 0.18));
  if (trail && trail.k > k) {
    const tw = Math.round(w * clamp01(trail.k));
    r.rect(x + w - tw, y, tw, h, trail.c);
  }
  const fw = Math.round(w * clamp01(k));
  r.rect(x + w - fw, y, fw, h, fill);
  if (h > 1) r.rect(x + w - fw, y, fw, 1, mix(fill, LIGHT, 0.45));
}

export function segments(r: Raster, x: number, y: number, n: number, lit: number, on: Rgb, off: Rgb, w = 2, h = 3, gap = 1, up = false): void {
  for (let k = 0; k < n; k++) {
    const c = k < lit ? on : off;
    if (up) r.rect(x, y - k * (h + gap), w, h, c);
    else r.rect(x + k * (w + gap), y, w, h, c);
  }
}

export function heart(r: Raster, x: number, y: number, c: Rgb, full = true): void {
  r.sprite(x, y, full ? ["##.##", "#####", ".###.", "..#.."] : ["##.##", "#...#", ".#.#.", "..#.."], { "#": c });
}

export function ring(r: Raster, cx: number, cy: number, rad: number, c: Rgb, a = 1, thick = 1): void {
  const n = Math.max(12, Math.ceil(rad * 7));
  for (let w = 0; w < thick; w++) for (let k = 0; k < n; k++) r.set(cx + Math.cos((k / n) * Math.PI * 2) * (rad - w), cy + Math.sin((k / n) * Math.PI * 2) * (rad - w), c, a);
}

export function oval(r: Raster, cx: number, cy: number, rx: number, ry: number, c: Rgb, a = 1): void {
  for (let py = Math.floor(cy - ry); py <= Math.ceil(cy + ry); py++)
    for (let px = Math.floor(cx - rx); px <= Math.ceil(cx + rx); px++) if (((px + 0.5 - cx) / rx) ** 2 + ((py + 0.5 - cy) / ry) ** 2 <= 1) r.set(px, py, c, a);
}

export function tri(r: Raster, ax: number, ay: number, bx: number, by: number, cx: number, cy: number, c: Rgb, a = 1): void {
  const x0 = Math.floor(Math.min(ax, bx, cx));
  const x1 = Math.ceil(Math.max(ax, bx, cx));
  const y0 = Math.floor(Math.min(ay, by, cy));
  const y1 = Math.ceil(Math.max(ay, by, cy));
  const d = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay);
  if (Math.abs(d) < 1e-6) return;
  for (let py = y0; py <= y1; py++)
    for (let px = x0; px <= x1; px++) {
      const x = px + 0.5;
      const y = py + 0.5;
      const u = ((bx - x) * (cy - y) - (cx - x) * (by - y)) / d;
      const v = ((cx - x) * (ay - y) - (ax - x) * (cy - y)) / d;
      if (u >= 0 && v >= 0 && u + v <= 1) r.set(px, py, c, a);
    }
}

export function star(r: Raster, x: number, y: number, s: number, c: Rgb, a = 1): void {
  r.rect(x - s, y, s * 2 + 1, 1, c, a);
  r.rect(x, y - s, 1, s * 2 + 1, c, a);
  if (s > 1) r.rect(x - 1, y - 1, 3, 3, c, a * 0.6);
}

export function burst(r: Raster, x: number, y: number, k: number, seed: number, hot: Rgb, cool: Rgb, n = 12, reach = 14, fall = 0): void {
  if (k <= 0 || k >= 1) return;
  const e = 1 - (1 - k) * (1 - k);
  for (let i = 0; i < n; i++) {
    const a = hash(seed + i) * Math.PI * 2;
    const d = (0.35 + 0.65 * hash(seed + i + 50)) * reach * e;
    const px = x + Math.cos(a) * d;
    const py = y + Math.sin(a) * d * 0.8 + fall * k * k * 12;
    const s = k < 0.4 ? 2 : 1;
    r.rect(px, py, s, s, mix(hot, cool, k), 1 - k * 0.6);
  }
  if (k < 0.3) r.disc(x, y, 2 + k * 14, mix(LIGHT, hot, k / 0.3), 1 - k / 0.3);
}

const masks = new Map<string, Float32Array>();

function mask(w: number, h: number, strength: number): Float32Array {
  const key = `${w}x${h}x${strength}`;
  let m = masks.get(key);
  if (m) return m;
  m = new Float32Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const d = ((x + 0.5 - w / 2) / (w / 2)) ** 2 + ((y + 0.5 - h / 2) / (h / 2)) ** 2;
      m[y * w + x] = d > 0.55 ? Math.min(1, (d - 0.55) * strength) : 0;
    }
  masks.set(key, m);
  return m;
}

export function vignette(r: Raster, strength: number, c: Rgb = BLACK, k = 1): void {
  const m = mask(r.w, r.h, strength);
  const d = r.data;
  for (let p = 0; p < m.length; p++) {
    const a = m[p] * k;
    if (a <= 0) continue;
    const i = p * 4;
    d[i] += (c[0] - d[i]) * a;
    d[i + 1] += (c[1] - d[i + 1]) * a;
    d[i + 2] += (c[2] - d[i + 2]) * a;
  }
}

export function put(r: Raster, x: number, y: number, c: Rgb): void {
  const i = (y * r.w + x) * 4;
  const d = r.data;
  d[i] = c[0];
  d[i + 1] = c[1];
  d[i + 2] = c[2];
  d[i + 3] = 255;
}

export function putRgb(r: Raster, x: number, y: number, red: number, green: number, blue: number): void {
  const i = (y * r.w + x) * 4;
  const d = r.data;
  d[i] = red;
  d[i + 1] = green;
  d[i + 2] = blue;
  d[i + 3] = 255;
}

const layers = new Map<string, Uint8ClampedArray>();

export function still(r: Raster, key: string, draw: (q: Raster) => void): void {
  let l = layers.get(key);
  if (!l || l.length !== r.data.length) {
    const q = new Raster(r.w, r.h);
    draw(q);
    l = q.data;
    layers.set(key, l);
  }
  r.data.set(l);
}

const fields = new Map<string, Float32Array>();

export function field(key: string, w: number, h: number, at: (x: number, y: number) => number): Float32Array {
  let f = fields.get(key);
  if (f) return f;
  f = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) f[y * w + x] = at(x, y);
  fields.set(key, f);
  return f;
}

export function lit(r: Raster, k: (p: number) => number, tint: Rgb = LIGHT): void {
  const d = r.data;
  const tr = tint[0] / 255;
  const tg = tint[1] / 255;
  const tb = tint[2] / 255;
  for (let p = 0, n = r.w * r.h; p < n; p++) {
    const v = k(p);
    const i = p * 4;
    d[i] *= v * tr;
    d[i + 1] *= v * tg;
    d[i + 2] *= v * tb;
  }
}

export function scanlines(r: Raster, k: number): void {
  for (let y = 1; y < r.h; y += 2) r.rect(0, y, r.w, 1, BLACK, k);
}

export function light(r: Raster, at: (x: number, y: number) => number, tint: Rgb = LIGHT): void {
  const d = r.data;
  for (let y = 0; y < r.h; y++)
    for (let x = 0; x < r.w; x++) {
      const i = (y * r.w + x) * 4;
      const k = at(x, y);
      d[i] = (d[i] * k * tint[0]) / 255;
      d[i + 1] = (d[i + 1] * k * tint[1]) / 255;
      d[i + 2] = (d[i + 2] * k * tint[2]) / 255;
    }
}

export function blocky(r: Raster, s: number): void {
  for (let y = 0; y < r.h; y += s)
    for (let x = 0; x < r.w; x += s) {
      const c = r.get(x, y);
      r.rect(x, y, s, s, c);
    }
}

export function shadow(r: Raster, cx: number, cy: number, rx: number, ry = rx * 0.4, a = 0.35): void {
  oval(r, cx, cy, rx, ry, BLACK, a);
}
