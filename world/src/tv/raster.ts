export type Rgb = [number, number, number];

export class Raster {
  readonly data: Uint8ClampedArray;

  constructor(
    readonly w: number,
    readonly h: number,
  ) {
    this.data = new Uint8ClampedArray(w * h * 4);
  }

  clear(c: Rgb): void {
    this.rect(0, 0, this.w, this.h, c);
  }

  set(x: number, y: number, c: Rgb, a = 1): void {
    const px = Math.floor(x);
    const py = Math.floor(y);
    if (px < 0 || py < 0 || px >= this.w || py >= this.h) return;
    const i = (py * this.w + px) * 4;
    const d = this.data;
    if (a >= 1) {
      d[i] = c[0];
      d[i + 1] = c[1];
      d[i + 2] = c[2];
    } else if (a > 0) {
      d[i] += (c[0] - d[i]) * a;
      d[i + 1] += (c[1] - d[i + 1]) * a;
      d[i + 2] += (c[2] - d[i + 2]) * a;
    }
    d[i + 3] = 255;
  }

  get(x: number, y: number): Rgb {
    const i = (Math.floor(y) * this.w + Math.floor(x)) * 4;
    return [this.data[i], this.data[i + 1], this.data[i + 2]];
  }

  rect(x: number, y: number, w: number, h: number, c: Rgb, a = 1): void {
    const x0 = Math.max(0, Math.floor(x));
    const y0 = Math.max(0, Math.floor(y));
    const x1 = Math.min(this.w, Math.floor(x + w));
    const y1 = Math.min(this.h, Math.floor(y + h));
    for (let py = y0; py < y1; py++) for (let px = x0; px < x1; px++) this.set(px, py, c, a);
  }

  vgrad(x: number, y: number, w: number, h: number, top: Rgb, bottom: Rgb): void {
    for (let k = 0; k < h; k++) {
      const t = h > 1 ? k / (h - 1) : 0;
      this.rect(x, y + k, w, 1, [top[0] + (bottom[0] - top[0]) * t, top[1] + (bottom[1] - top[1]) * t, top[2] + (bottom[2] - top[2]) * t]);
    }
  }

  disc(cx: number, cy: number, r: number, c: Rgb, a = 1): void {
    for (let py = Math.floor(cy - r); py <= Math.ceil(cy + r); py++)
      for (let px = Math.floor(cx - r); px <= Math.ceil(cx + r); px++) if ((px + 0.5 - cx) ** 2 + (py + 0.5 - cy) ** 2 <= r * r) this.set(px, py, c, a);
  }

  sprite(x: number, y: number, rows: readonly string[], palette: Record<string, Rgb>, flip = false, scale = 1): void {
    rows.forEach((row, j) => {
      for (let i = 0; i < row.length; i++) {
        const ch = row[flip ? row.length - 1 - i : i];
        const c = palette[ch];
        if (c) this.rect(x + i * scale, y + j * scale, scale, scale, c);
      }
    });
  }
}
