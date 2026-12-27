import { cloud, hash, hills, loop, mix, person, sky, stars, wave } from "../tv/kit";
import type { Raster, Rgb } from "../tv/raster";
import type { Show } from "../tv/show";
import { line } from "../tv/games/kit";

export const REEL = { shot: 9, fade: 0.6, start: 1.2, grain: 0.035, vignette: 0.32, fallback: "drama" };

type Scene = (r: Raster, t: number, shot: number) => void;

const K: Rgb = [6, 6, 10];
const W: Rgb = [246, 244, 238];

const wrap = (x: number, m: number) => ((x % m) + m) % m;

function band(r: Raster, y: number, h: number, c: Rgb, a = 1): void {
  r.rect(0, y, r.w, h, c, a);
}

function skyline(r: Raster, base: number, seed: number, shift: number, c: Rgb, lit: Rgb | null, minH: number, maxH: number): void {
  let x = -wrap(shift, 24);
  let k = Math.floor(shift / 24);
  while (x < r.w) {
    const w = 10 + Math.floor(hash(seed + k) * 14);
    const h = minH + Math.floor(hash(seed + k * 7) * (maxH - minH));
    r.rect(x, base - h, w - 1, h, c);
    if (lit) for (let wy = base - h + 3; wy < base - 2; wy += 4) for (let wx = x + 2; wx < x + w - 3; wx += 3) if (hash(seed * 3 + wx * 17 + wy * 31 + k) > 0.62) r.set(wx, wy, lit);
    x += w;
    k++;
  }
}

function blocky(r: Raster, cx: number, cy: number, rad: number, c: Rgb, a = 1): void {
  for (let y = -rad; y <= rad; y++) {
    const half = Math.round(Math.sqrt(Math.max(0, rad * rad - y * y)) / 2) * 2;
    r.rect(cx - half, cy + y, half * 2, 1, c, a);
  }
}

function silhouette(r: Raster, x: number, y: number, c: Rgb, h = 1, hat = false): void {
  const s = h;
  r.rect(x - 2 * s, y - 13 * s, 4 * s, 4 * s, c);
  r.rect(x - 3 * s, y - 9 * s, 6 * s, 6 * s, c);
  r.rect(x - 2 * s, y - 3 * s, 2 * s, 3 * s, c);
  r.rect(x + 0 * s, y - 3 * s, 2 * s, 3 * s, c);
  if (hat) {
    r.rect(x - 4 * s, y - 13 * s, 8 * s, 1 * s, c);
    r.rect(x - 2 * s, y - 15 * s, 4 * s, 2 * s, c);
  }
}

function rays(r: Raster, x: number, y: number, n: number, len: number, c: Rgb, a: number, turn: number): void {
  for (let k = 0; k < n; k++) {
    const ang = turn + (k / n) * Math.PI * 2;
    line(r, x, y, x + Math.cos(ang) * len, y + Math.sin(ang) * len, c, a);
  }
}

const action: Scene = (r, t, shot) => {
  if (shot % 2 === 0) {
    sky(r, [10, 12, 30], [60, 32, 52]);
    skyline(r, 62, 3, t * 6, [24, 22, 40], [255, 200, 120], 18, 40);
    skyline(r, 66, 9, t * 18, [14, 12, 24], [255, 170, 90], 10, 24);
    band(r, 66, 14, [20, 18, 26]);
    for (let x = 0; x < r.w; x += 16) r.rect(wrap(x - t * 90, r.w + 16) - 8, 72, 8, 1, [220, 200, 120]);
    const cx = 70 + wave(t, 3) * 10;
    r.rect(cx, 61, 26, 6, [200, 40, 46]);
    r.rect(cx + 6, 57, 14, 4, [160, 30, 36]);
    r.rect(cx + 8, 58, 9, 2, [120, 170, 210]);
    r.rect(cx + 3, 66, 5, 3, K);
    r.rect(cx + 18, 66, 5, 3, K);
    for (let k = 0; k < 4; k++) line(r, cx + 26, 62 + k, cx + 26 + 30 + k * 6, 60 + k * 2, [255, 240, 190], 0.35 - k * 0.06);
    for (let k = 0; k < 6; k++) r.rect(cx - 10 - k * 9, 63 + (k % 2), 7, 1, W, 0.4 - k * 0.06);
  } else {
    sky(r, [40, 16, 10], [120, 50, 20]);
    const k = loop(t, 2.4);
    for (let i = 4; i > 0; i--) blocky(r, 120, 52, Math.round((8 + i * 7) * (0.6 + k * 0.6)), mix([255, 220, 120], [200, 40, 10], i / 4), 0.5 + 0.1 * i * (1 - k));
    rays(r, 120, 52, 14, 60 * k, [255, 230, 150], 0.25 * (1 - k), t * 0.3);
    band(r, 62, 18, [30, 14, 10]);
    const run = wrap(t * 40, 220) - 20;
    silhouette(r, run, 62, K, 2);
    r.rect(run - 6 + ((t * 8) % 2 < 1 ? 0 : 2), 60, 4, 2, K);
  }
};

const comedy: Scene = (r, t, shot) => {
  sky(r, [120, 200, 250], [200, 236, 255]);
  for (let k = 0; k < 4; k++) cloud(r, wrap(k * 55 - t * 6, r.w + 40) - 30, 6 + (k % 2) * 7, 3);
  hills(r, 58, 4, 30, t * 3, [120, 196, 100], 2);
  band(r, 62, 18, [96, 170, 80]);
  if (shot % 2 === 0) {
    r.rect(30, 34, 40, 28, [250, 214, 120]);
    r.rect(26, 30, 48, 6, [210, 80, 70]);
    r.rect(44, 48, 10, 14, [140, 90, 60]);
    r.rect(34, 40, 8, 7, [170, 220, 250]);
    r.rect(58, 40, 8, 7, [170, 220, 250]);
    const ph = loop(t, 3.2);
    const slip = ph > 0.45 && ph < 0.8;
    const x = 90 + ph * 60;
    if (slip) r.rect(x - 4, 55, 18, 6, [80, 120, 210]);
    else person(r, x, 44, { shirt: [80, 120, 210], legs: [40, 40, 60], pose: "walk", t, scale: 2 });
    r.rect(122, 60, 6, 2, [250, 220, 60]);
    if (slip) for (let k = 0; k < 3; k++) r.rect(x + 2 + k * 6, 48 - k * 2, 2, 2, [255, 255, 255]);
  } else {
    const bounce = Math.abs(Math.sin(t * 3.2));
    person(r, 70, 40 - bounce * 10, { shirt: [230, 90, 120], legs: [50, 40, 70], pose: "wave", t, scale: 2 });
    person(r, 110, 40, { shirt: [250, 180, 40], legs: [60, 50, 40], pose: loop(t, 1.6) < 0.5 ? "talk" : "stand", t, scale: 2 });
    for (let k = 0; k < 5; k++) r.rect(60 + k * 14, 18 + ((t * 30 + k * 9) % 12), 3, 3, [255, 255, 255], 0.7);
  }
};

const drama: Scene = (r, t, shot) => {
  if (shot % 2 === 0) {
    sky(r, [20, 26, 44], [40, 52, 78]);
    r.rect(40, 8, 112, 64, [12, 16, 28]);
    r.rect(44, 12, 104, 56, [46, 62, 92]);
    r.rect(95, 12, 2, 56, [12, 16, 28]);
    r.rect(44, 39, 104, 2, [12, 16, 28]);
    for (let k = 0; k < 70; k++) {
      const x = 44 + hash(k) * 104;
      const y = 12 + wrap(hash(k + 9) * 56 + t * (30 + hash(k + 3) * 20), 56);
      r.rect(x, y, 1, 3, [150, 180, 220], 0.6);
    }
    silhouette(r, 120, 72, [8, 10, 16], 2);
    blocky(r, 24, 50, 10, [255, 190, 110], 0.2 + 0.05 * wave(t, 4));
    r.rect(20, 50, 8, 22, [60, 40, 30]);
  } else {
    sky(r, [36, 24, 20], [70, 46, 34]);
    blocky(r, 96, 20, 22, [255, 200, 130], 0.12);
    r.rect(56, 52, 80, 4, [90, 60, 40]);
    r.rect(60, 56, 4, 24, [60, 40, 28]);
    r.rect(128, 56, 4, 24, [60, 40, 28]);
    const a = 0.5 + 0.5 * wave(t, 7);
    person(r, 66, 36, { shirt: [90, 70, 120], legs: [40, 30, 40], pose: "sit", t, scale: 2 });
    person(r, 116, 36, { shirt: [140, 60, 60], legs: [40, 30, 40], pose: a > 0.6 ? "talk" : "sit", t, scale: 2 });
    r.rect(92, 46, 6, 6, [240, 230, 200]);
    blocky(r, 95, 44, 3, [255, 220, 150], 0.6 + 0.2 * wave(t, 1.3));
  }
};

const sciFi: Scene = (r, t, shot) => {
  if (shot % 2 === 0) {
    sky(r, [4, 4, 14], [16, 10, 40]);
    stars(r, 120, 5, t * 8);
    blocky(r, 150, 56, 26, [70, 90, 170]);
    blocky(r, 150, 56, 26, [120, 160, 240], 0.25);
    for (let y = 46; y < 66; y += 4) r.rect(126, y, 48, 1, [150, 190, 250], 0.25);
    const x = wrap(t * 22, r.w + 60) - 40;
    r.rect(x, 30, 28, 5, [200, 208, 220]);
    r.rect(x + 6, 26, 12, 4, [160, 170, 190]);
    r.rect(x - 6, 31, 6, 3, [90, 220, 255]);
    r.rect(x - 14, 32, 8, 1, [90, 220, 255], 0.5);
  } else {
    sky(r, [6, 8, 18], [10, 14, 30]);
    const cx = 96;
    const cy = 40;
    for (let k = 0; k < 8; k++) {
      const d = wrap(k / 8 + t * 0.25, 1);
      const s = 4 + d * d * 110;
      const c = mix([20, 40, 80], [80, 230, 255], d);
      r.rect(cx - s, cy - s * 0.42, s * 2, 1, c, 0.8);
      r.rect(cx - s, cy + s * 0.42, s * 2, 1, c, 0.8);
      r.rect(cx - s, cy - s * 0.42, 1, s * 0.84, c, 0.8);
      r.rect(cx + s, cy - s * 0.42, 1, s * 0.84, c, 0.8);
    }
    line(r, 0, 80, cx, cy, [60, 120, 200], 0.4);
    line(r, 192, 80, cx, cy, [60, 120, 200], 0.4);
    silhouette(r, cx, 64, [4, 6, 12], 2);
  }
};

const fantasy: Scene = (r, t, shot) => {
  sky(r, [20, 16, 50], [90, 60, 120]);
  stars(r, 60, 12, 0);
  blocky(r, 150, 18, 12, [250, 240, 210]);
  if (shot % 2 === 0) {
    hills(r, 60, 10, 40, 0, [40, 30, 70], 2);
    r.rect(70, 30, 40, 30, [30, 24, 56]);
    for (const [x, h] of [[66, 40], [84, 46], [104, 38]] as [number, number][]) {
      r.rect(x, 60 - h, 10, h, [30, 24, 56]);
      for (let k = 0; k < 3; k++) r.rect(x + k * 4, 58 - h, 2, 2, [30, 24, 56]);
    }
    for (const [x, y] of [[88, 30], [70, 34], [106, 36]] as [number, number][]) r.rect(x, y, 2, 3, [255, 210, 120], 0.6 + 0.4 * wave(t + x, 2.3));
    band(r, 60, 20, [24, 20, 44]);
  } else {
    hills(r, 64, 14, 22, t * 4, [44, 34, 76], 2);
    band(r, 66, 14, [26, 20, 46]);
    const x = wrap(t * 26, r.w + 80) - 40;
    const flap = wave(t, 0.8);
    r.rect(x, 30, 26, 5, [20, 12, 30]);
    r.rect(x + 22, 27, 8, 5, [20, 12, 30]);
    r.rect(x - 10, 32, 12, 2, [20, 12, 30]);
    r.rect(x + 6, 30 - Math.round(flap * 9), 12, Math.round(Math.abs(flap) * 9) + 1, [20, 12, 30]);
  }
  for (let k = 0; k < 30; k++) r.set(wrap(hash(k) * r.w + t * 4, r.w), wrap(hash(k + 5) * 70 - t * (6 + k % 4), 70), [255, 230, 160], 0.4 + 0.5 * hash(k + Math.floor(t * 4)));
};

const horror: Scene = (r, t, shot) => {
  const flash = loop(t, 6.3) > 0.93 ? 1 : 0;
  sky(r, mix([8, 10, 16], [140, 150, 170], flash), mix([16, 18, 24], [90, 100, 120], flash));
  if (shot % 2 === 0) {
    blocky(r, 40, 16, 8, [200, 200, 190], 0.6);
    r.rect(80, 34, 40, 30, [12, 12, 18]);
    r.rect(76, 30, 48, 5, [12, 12, 18]);
    r.rect(86, 42, 7, 7, [255, 200, 90], loop(t, 1.7) < 0.8 ? 0.9 : 0.15);
    r.rect(106, 42, 7, 7, [30, 30, 40]);
    for (let k = 0; k < 9; k++) {
      const x = k * 22 + 4;
      r.rect(x, 20 + (k % 3) * 6, 3, 60, [6, 8, 10]);
      line(r, x + 1, 30 + (k % 3) * 6, x + 10, 22 + (k % 3) * 6, [6, 8, 10]);
    }
    for (let y = 58; y < 80; y++) band(r, y, 1, [70, 80, 90], 0.08 + 0.04 * wave(t + y * 0.2, 5));
  } else {
    r.clear([6, 6, 8]);
    for (let k = 0; k < 6; k++) {
      const s = 20 + k * 14;
      r.rect(96 - s, 40 - s * 0.45, s * 2, 1, [30, 28, 34]);
      r.rect(96 - s, 40 + s * 0.45, s * 2, 1, [30, 28, 34]);
    }
    const open = 0.5 + 0.5 * wave(t, 8);
    r.rect(88, 28, 16, 26, [20, 18, 22]);
    r.rect(88, 28, Math.round(16 * open), 26, [230, 210, 160], 0.7);
    r.rect(88 + Math.round(16 * open), 28, 1, 26, [10, 8, 10]);
  }
};

const thriller: Scene = (r, t, shot) => {
  sky(r, [8, 12, 20], [24, 34, 50]);
  if (shot % 2 === 0) {
    skyline(r, 80, 21, 0, [12, 16, 26], [200, 220, 255], 30, 60);
    const ang = -Math.PI / 2 + 0.6 * wave(t, 6);
    for (let k = 0; k < 8; k++) line(r, 150, 80, 150 + Math.cos(ang + (k - 4) * 0.02) * 120, 80 + Math.sin(ang + (k - 4) * 0.02) * 120, [200, 220, 255], 0.12);
    r.rect(40, 30, 40, 2, [30, 36, 50]);
    silhouette(r, 60, 30, [4, 6, 10], 1);
  } else {
    band(r, 50, 30, [20, 22, 30]);
    const pulse = 0.5 + 0.5 * wave(t, 1.1);
    blocky(r, 160, 20, 6, [255, 40, 40], 0.3 + 0.6 * pulse);
    for (let k = 0; k < 5; k++) r.rect(20 + k * 34, 50, 2, 30, [10, 10, 14]);
    const x = wrap(t * 14, 230) - 20;
    silhouette(r, x, 70, [4, 4, 8], 2);
    line(r, x, 70, x - 40, 78, [4, 4, 8], 0.6);
  }
};

const crime: Scene = (r, t, shot) => {
  if (shot % 2 === 0) {
    r.clear([30, 30, 34]);
    for (let y = 0; y < r.h; y += 8) band(r, y + Math.round(wave(t, 9) * 2), 4, [200, 196, 180], 0.35);
    silhouette(r, 96, 80, [10, 10, 12], 4, true);
    for (let k = 0; k < 12; k++) r.set(110 + wave(t + k, 3) * 3 + k * 0.4, 30 - k * 2 - ((t * 6) % 2), [200, 200, 200], 0.4 - k * 0.03);
    r.rect(108, 30, 6, 1, [255, 80, 60]);
  } else {
    sky(r, [16, 16, 22], [40, 40, 48]);
    band(r, 56, 24, [26, 26, 32]);
    for (let k = 0; k < 60; k++) r.rect(hash(k) * r.w, wrap(hash(k + 2) * 80 + t * 50, 80), 1, 2, [170, 170, 190], 0.4);
    const x = wrap(t * 30, 260) - 40;
    r.rect(x, 54, 30, 6, [18, 18, 22]);
    r.rect(x + 6, 50, 16, 4, [18, 18, 22]);
    for (let k = 0; k < 3; k++) line(r, x + 30, 56 + k, x + 70, 58 + k * 3, [255, 240, 200], 0.25);
    for (let y = 60; y < 80; y += 2) r.rect(x + 30, y, 30, 1, [255, 240, 200], 0.06);
    r.rect(150, 20, 2, 36, [60, 60, 70]);
    blocky(r, 151, 20, 4, [255, 220, 150], 0.5);
  }
};

const romance: Scene = (r, t, shot) => {
  if (shot % 2 === 0) {
    sky(r, [250, 150, 110], [255, 210, 160], 50);
    blocky(r, 96, 50, 14, [255, 230, 170]);
    band(r, 50, 12, [60, 110, 160]);
    for (let y = 52; y < 62; y += 2) r.rect(80 + wave(t + y, 3) * 4, y, 32 - (y - 52) * 2, 1, [255, 220, 170], 0.6);
    band(r, 62, 18, [230, 190, 140]);
    const x = 40 + loop(t, 18) * 100;
    silhouette(r, x, 70, [60, 40, 50], 2);
    silhouette(r, x + 10, 70, [70, 40, 60], 2);
  } else {
    sky(r, [24, 18, 40], [50, 30, 60]);
    for (let k = 0; k < 24; k++) blocky(r, 8 + k * 8, 10 + Math.round(4 * Math.sin(k * 0.8)), 2, [255, 210, 130], 0.4 + 0.4 * hash(k + Math.floor(t * 2)));
    r.rect(60, 50, 72, 4, [90, 60, 50]);
    person(r, 70, 36, { shirt: [180, 80, 110], legs: [40, 30, 40], pose: "sit", t, scale: 2 });
    person(r, 110, 36, { shirt: [80, 100, 160], legs: [40, 30, 40], pose: loop(t, 5) < 0.5 ? "sit" : "talk", t, scale: 2 });
    blocky(r, 96, 46, 2, [255, 230, 160], 0.9);
  }
};

const animation: Scene = (r, t, shot) => {
  sky(r, shot % 2 === 0 ? [110, 190, 255] : [255, 170, 210], shot % 2 === 0 ? [180, 230, 255] : [255, 220, 240]);
  for (let k = 0; k < 4; k++) cloud(r, wrap(k * 60 - t * 10, r.w + 40) - 30, 8 + (k % 2) * 8, 3);
  hills(r, 62, 6, 20, t * 20, [100, 210, 120], 2);
  band(r, 64, 16, [80, 180, 90]);
  for (let k = 0; k < 6; k++) {
    const x = wrap(k * 40 - t * 30, r.w + 40) - 20;
    r.rect(x, 46 - (k % 3) * 8, 18, 4, [240, 150, 60]);
  }
  const hop = Math.abs(Math.sin(t * 3));
  const y = 56 - hop * 20;
  r.rect(86, y, 14, 12, [255, 210, 60]);
  r.rect(89, y + 3, 3, 3, K);
  r.rect(95, y + 3, 3, 3, K);
  r.rect(90, y + 8, 6, 1, [200, 60, 60]);
  for (let k = 0; k < 5; k++) r.rect(wrap(k * 37 - t * 30, r.w), 30 + (k % 2) * 6, 4, 4, [255, 255, 140], 0.6 + 0.4 * wave(t + k, 0.6));
};

const western: Scene = (r, t, shot) => {
  sky(r, [250, 170, 90], [255, 220, 150], 60);
  blocky(r, 140, 26, 12, [255, 240, 180]);
  if (shot % 2 === 0) {
    for (const [x, w, h] of [[10, 40, 26], [60, 30, 18], [130, 50, 32]] as [number, number, number][]) {
      r.rect(x, 60 - h, w, h, [170, 90, 50]);
      r.rect(x, 60 - h, w, 2, [200, 120, 70]);
    }
    band(r, 60, 20, [210, 150, 90]);
    const x = wrap(t * 24, r.w + 20) - 10;
    blocky(r, x, 66 - Math.abs(Math.sin(t * 5)) * 4, 4, [130, 90, 50]);
    silhouette(r, 160, 72, [60, 30, 20], 2, true);
  } else {
    band(r, 50, 30, [190, 130, 80]);
    for (let k = 0; k < 4; k++) {
      r.rect(10 + k * 46, 28, 40, 26, [110, 60, 34]);
      r.rect(10 + k * 46, 24, 40, 5, [90, 48, 26]);
      r.rect(24 + k * 46, 40, 12, 14, [60, 34, 20]);
    }
    silhouette(r, 60, 70, [40, 20, 14], 2, true);
    silhouette(r, 140, 70, [40, 20, 14], 2, true);
  }
};

const musical: Scene = (r, t) => {
  r.clear([14, 8, 24]);
  band(r, 60, 20, [50, 20, 40]);
  const colours: Rgb[] = [
    [255, 90, 140],
    [90, 200, 255],
    [255, 210, 90],
  ];
  colours.forEach((c, k) => {
    const x = 40 + k * 56 + wave(t + k, 4) * 14;
    for (let y = 0; y < 62; y++) r.rect(x - y * 0.28, y, Math.max(1, y * 0.56), 1, c, 0.12);
    blocky(r, x, 66, 10, c, 0.3);
    person(r, x - 2, 48 - Math.abs(Math.sin(t * 4 + k)) * 4, { shirt: c, legs: [30, 20, 40], pose: loop(t + k * 0.3, 0.8) < 0.5 ? "wave" : "walk", t, scale: 2 });
  });
  for (let k = 0; k < 16; k++) r.rect(k * 12 + 4, 2, 4, 3, colours[k % 3], 0.5 + 0.5 * wave(t + k * 0.2, 1));
};

const period: Scene = (r, t, shot) => {
  if (shot % 2 === 0) {
    r.clear([40, 24, 18]);
    for (let k = 0; k < 6; k++) r.rect(k * 34 + 6, 0, 8, 80, [70, 44, 30]);
    for (const x of [48, 144]) {
      r.rect(x - 1, 0, 2, 10, [200, 160, 80]);
      r.rect(x - 10, 10, 20, 3, [220, 180, 90]);
      for (let k = 0; k < 5; k++) blocky(r, x - 8 + k * 4, 8, 1, [255, 220, 150], 0.7 + 0.3 * wave(t + k, 0.7));
    }
    band(r, 62, 18, [110, 70, 44]);
    for (let k = 0; k < 3; k++) {
      const a = t * 0.8 + k * 2.1;
      const x = 96 + Math.cos(a) * 50;
      person(r, x, 44, { shirt: [180, 60, 80], legs: [180, 60, 80], pose: "walk", t, scale: 2 });
      person(r, x + 8, 44, { shirt: [40, 40, 60], legs: [30, 30, 40], pose: "walk", t, scale: 2 });
    }
  } else {
    sky(r, [140, 160, 190], [230, 200, 160], 56);
    band(r, 56, 24, [110, 100, 90]);
    for (let x = 0; x < r.w; x += 6) r.rect(wrap(x - t * 12, r.w), 60 + ((x / 6) % 2) * 3, 4, 2, [90, 80, 74]);
    const x = wrap(t * 18, r.w + 80) - 60;
    r.rect(x, 40, 30, 14, [40, 28, 24]);
    r.rect(x + 34, 44, 16, 6, [60, 40, 30]);
    r.rect(x + 46, 38, 6, 8, [60, 40, 30]);
    blocky(r, x + 6, 56, 5, [30, 20, 16]);
    blocky(r, x + 24, 56, 5, [30, 20, 16]);
  }
};

const nature: Scene = (r, t, shot) => {
  if (shot % 2 === 0) {
    sky(r, [255, 180, 110], [255, 230, 170], 56);
    blocky(r, 60, 44, 16, [255, 220, 150], 0.8);
    band(r, 56, 24, [200, 160, 80]);
    r.rect(130, 30, 4, 26, [70, 50, 30]);
    r.rect(112, 26, 40, 6, [70, 90, 40]);
    const x = wrap(t * 6, r.w + 60) - 30;
    r.rect(x, 44, 14, 8, [190, 130, 60]);
    r.rect(x + 10, 26, 3, 18, [190, 130, 60]);
    r.rect(x + 10, 24, 6, 4, [190, 130, 60]);
    r.rect(x + 1, 52, 2, 6, [150, 100, 50]);
    r.rect(x + 10, 52, 2, 6, [150, 100, 50]);
  } else {
    sky(r, [30, 70, 50], [80, 130, 80]);
    for (let k = 0; k < 10; k++) r.rect(k * 20 + 4, 0, 6, 80, [30, 50, 34]);
    for (let k = 0; k < 5; k++) line(r, 40 + k * 22, 0, 20 + k * 30, 80, [255, 240, 180], 0.12 + 0.05 * wave(t + k, 5));
    band(r, 64, 16, [50, 80, 40]);
    const x = 80 + wave(t, 12) * 20;
    r.rect(x, 50, 16, 8, [160, 110, 70]);
    r.rect(x + 14, 42, 4, 10, [160, 110, 70]);
    r.rect(x + 13, 38, 2, 4, [120, 80, 50]);
    r.rect(x + 17, 38, 2, 4, [120, 80, 50]);
    r.rect(x + 2, 58, 2, 6, [130, 90, 60]);
    r.rect(x + 12, 58, 2, 6, [130, 90, 60]);
  }
};

const ocean: Scene = (r, t, shot) => {
  sky(r, [20, 110, 170], [6, 30, 70]);
  for (let k = 0; k < 6; k++) line(r, 30 + k * 30 + wave(t + k, 7) * 6, 0, 10 + k * 34, 80, [140, 220, 255], 0.08);
  if (shot % 2 === 0) {
    const x = wrap(t * 8, r.w + 120) - 90;
    r.rect(x, 30, 70, 12, [30, 50, 80]);
    r.rect(x + 66, 32, 14, 8, [30, 50, 80]);
    r.rect(x - 12, 33 + Math.round(wave(t, 2) * 3), 14, 4, [30, 50, 80]);
    r.rect(x + 20, 40, 30, 3, [60, 90, 120]);
  } else {
    band(r, 66, 14, [190, 170, 120]);
    for (let k = 0; k < 7; k++) {
      const x = 14 + k * 26;
      r.rect(x, 50, 4, 16, [240, 110, 100]);
      r.rect(x - 4, 50 + (k % 3) * 3, 12, 3, [250, 150, 90]);
    }
  }
  for (let k = 0; k < 14; k++) {
    const a = t * 0.9 + k * 0.45;
    const x = wrap(100 + Math.cos(a) * 40 + k * 3 + t * 10, r.w);
    const y = 46 + Math.sin(a * 1.3) * 12;
    r.rect(x, y, 4, 2, [250, 210, 80]);
    r.set(x - 1, y, [250, 210, 80]);
  }
  for (let k = 0; k < 12; k++) r.set(hash(k) * r.w, wrap(hash(k + 4) * 80 - t * 12, 80), [200, 240, 255], 0.6);
};

const space: Scene = (r, t, shot) => {
  r.clear([2, 2, 8]);
  stars(r, 140, 31, t * 2);
  if (shot % 2 === 0) {
    for (let x = 0; x < r.w; x++) {
      const y = 62 + Math.round(((x - 96) * (x - 96)) / 900);
      r.rect(x, y, 1, r.h - y, [30, 80, 150]);
      r.set(x, y, [120, 200, 255]);
    }
    const sun = loop(t, 18);
    blocky(r, 40 + sun * 30, 60, 4, [255, 240, 200], 0.9);
    const x = wrap(t * 10, r.w + 30) - 15;
    r.rect(x, 26, 10, 4, [200, 200, 210]);
    r.rect(x - 10, 27, 8, 2, [80, 120, 200]);
    r.rect(x + 12, 27, 8, 2, [80, 120, 200]);
  } else {
    for (let k = 0; k < 4; k++) blocky(r, 96, 40, 30 - k * 6, mix([120, 40, 160], [255, 150, 200], k / 4), 0.12);
    for (let k = 0; k < 70; k++) {
      const a = t * 0.2 + k * 0.6;
      const d = 4 + (k % 14) * 2.6;
      r.set(96 + Math.cos(a + d * 0.12) * d * 1.8, 40 + Math.sin(a + d * 0.12) * d * 0.7, [255, 230, 240], 0.7);
    }
  }
};

const history: Scene = (r, t, shot) => {
  if (shot % 2 === 0) {
    sky(r, [200, 180, 150], [240, 220, 190], 60);
    const pan = t * 3;
    for (let k = 0; k < 8; k++) {
      const x = wrap(k * 28 - pan, r.w + 28) - 14;
      const h = k % 3 === 1 ? 20 : 34;
      r.rect(x, 60 - h, 8, h, [220, 206, 180]);
      r.rect(x - 2, 60 - h - 3, 12, 3, [200, 186, 160]);
      r.rect(x + 2, 60 - h, 1, h, [190, 176, 150]);
    }
    r.rect(0, 22, r.w, 4, [210, 196, 170]);
    band(r, 60, 20, [170, 150, 120]);
  } else {
    r.clear([214, 192, 150]);
    for (let k = 0; k < 12; k++) r.rect(hash(k) * 180, hash(k + 3) * 70, 20 + hash(k + 6) * 20, 10, [190, 166, 120]);
    const pts: [number, number][] = [[20, 60], [50, 40], [90, 50], [120, 24], [160, 34], [176, 16]];
    const k = loop(t, 9) * (pts.length - 1);
    for (let i = 0; i < Math.floor(k); i++) line(r, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], [150, 40, 40]);
    const i = Math.floor(k);
    if (i < pts.length - 1) {
      const u = k - i;
      line(r, pts[i][0], pts[i][1], pts[i][0] + (pts[i + 1][0] - pts[i][0]) * u, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * u, [150, 40, 40]);
    }
    for (const [x, y] of pts) r.rect(x - 1, y - 1, 3, 3, [90, 30, 30]);
  }
};

const science: Scene = (r, t, shot) => {
  r.clear([8, 16, 30]);
  for (let x = 0; x < r.w; x += 12) r.rect(x, 0, 1, r.h, [20, 40, 70]);
  for (let y = 0; y < r.h; y += 12) r.rect(0, y, r.w, 1, [20, 40, 70]);
  if (shot % 2 === 0) {
    blocky(r, 96, 40, 5, [255, 120, 90]);
    for (let k = 0; k < 3; k++) {
      const tilt = (k * Math.PI) / 3;
      for (let a = 0; a < 64; a++) {
        const q = (a / 64) * Math.PI * 2;
        const ex = Math.cos(q) * 44;
        const ey = Math.sin(q) * 12;
        r.set(96 + ex * Math.cos(tilt) - ey * Math.sin(tilt), 40 + (ex * Math.sin(tilt) + ey * Math.cos(tilt)) * 0.6, [90, 200, 255], 0.5);
      }
      const q = t * (1.4 + k * 0.4) + k;
      const ex = Math.cos(q) * 44;
      const ey = Math.sin(q) * 12;
      blocky(r, 96 + ex * Math.cos(tilt) - ey * Math.sin(tilt), 40 + (ex * Math.sin(tilt) + ey * Math.cos(tilt)) * 0.6, 2, [180, 240, 255]);
    }
  } else {
    for (let x = 0; x < r.w; x += 2) {
      const a = x * 0.08 + t * 1.6;
      const y1 = 40 + Math.sin(a) * 18;
      const y2 = 40 - Math.sin(a) * 18;
      r.rect(x, y1, 2, 2, [255, 120, 160]);
      r.rect(x, y2, 2, 2, [90, 200, 255]);
      if (x % 10 === 0) for (let y = Math.min(y1, y2); y < Math.max(y1, y2); y += 2) r.set(x, y, [200, 220, 240], 0.5);
    }
  }
};

const travel: Scene = (r, t, shot) => {
  if (shot % 2 === 0) {
    sky(r, [120, 180, 230], [200, 230, 250], 40);
    hills(r, 40, 12, 30, t * 2, [120, 140, 170], 2);
    hills(r, 56, 10, 20, t * 5, [80, 140, 90], 2);
    band(r, 56, 24, [90, 150, 90]);
    for (let y = 56; y < 80; y++) {
      const x = 96 + Math.sin(y * 0.18 + t * 0.8) * 18 * ((y - 56) / 24);
      r.rect(x - 2 - (y - 56) * 0.2, y, 4 + (y - 56) * 0.4, 1, [70, 70, 80]);
    }
    const cy = 56 + loop(t, 6) * 22;
    r.rect(96 + Math.sin(cy * 0.18 + t * 0.8) * 18 * ((cy - 56) / 24) - 2, cy, 4, 3, [220, 60, 60]);
  } else {
    sky(r, [250, 150, 90], [255, 210, 140], 60);
    blocky(r, 150, 50, 12, [255, 230, 170], 0.9);
    band(r, 60, 20, [60, 70, 90]);
    r.rect(0, 40, r.w, 3, [40, 40, 50]);
    for (let x = 0; x < r.w; x += 16) {
      r.rect(x, 43, 3, 17, [40, 40, 50]);
      line(r, x, 43, x + 8, 56, [40, 40, 50]);
    }
    const x = wrap(t * 26, r.w + 120) - 100;
    for (let k = 0; k < 5; k++) r.rect(x + k * 20, 32, 18, 8, k === 0 ? [180, 40, 40] : [60, 60, 80]);
    for (let k = 1; k < 5; k++) r.rect(x + k * 20 + 3, 34, 12, 2, [255, 220, 150]);
    r.rect(x + 2, 26, 4, 6, [40, 40, 50]);
  }
};

export const SCENES: Record<string, Scene> = {
  action,
  comedy,
  drama,
  sci_fi: sciFi,
  fantasy,
  horror,
  thriller,
  crime,
  romance,
  animation,
  western,
  musical,
  period,
  nature,
  ocean,
  space,
  history,
  science,
  travel,
};

function finish(r: Raster, t: number, dim: number): void {
  const V = REEL.vignette;
  for (let y = 0; y < r.h; y++)
    for (let x = 0; x < r.w; x++) {
      const dx = (x - r.w / 2) / (r.w / 2);
      const dy = (y - r.h / 2) / (r.h / 2);
      const v = Math.min(1, Math.max(0, (dx * dx + dy * dy - 0.55) * V));
      const g = (hash(x * 13 + y * 7919 + Math.floor(t * 24) * 104729) - 0.5) * REEL.grain;
      const a = Math.min(1, v + dim);
      if (a > 0.002) r.set(x, y, K, a);
      if (g > 0) r.set(x, y, W, g);
    }
}

export function paintCinema(r: Raster, show: Show, t: number): void {
  const scene = SCENES[show.program] ?? SCENES[REEL.fallback];
  const shot = Math.floor(t / REEL.shot);
  const within = t - shot * REEL.shot;
  scene(r, t, shot);
  const fade = Math.max(0, 1 - Math.min(within, REEL.shot - within) / REEL.fade);
  const start = Math.max(0, 1 - t / REEL.start);
  finish(r, t, Math.max(fade, start));
}
