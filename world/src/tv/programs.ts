import { centred, fit, text, textWidth, upper } from "./font";
import { HAIR, INK, SKIN, WHITE, bubble, card, cloud, hash, hills, loop, mix, person, sky, stars, sun, ticker, wave, type Frame, type Look } from "./kit";
import type { Rgb } from "./raster";

export const LOOKS: Record<string, Look> = {
  haber: { main: [176, 28, 40], accent: [232, 56, 64], ink: [14, 22, 44], paper: WHITE },
  film: { main: [24, 24, 28], accent: [212, 176, 92], ink: [10, 10, 12], paper: WHITE },
  dizi: { main: [92, 40, 120], accent: [238, 132, 186], ink: [30, 16, 40], paper: WHITE },
  belgesel: { main: [20, 92, 108], accent: [246, 200, 72], ink: [8, 34, 44], paper: WHITE },
  spor: { main: [18, 112, 58], accent: [250, 220, 40], ink: [8, 40, 20], paper: WHITE },
  cizgi_film: { main: [250, 120, 30], accent: [70, 200, 250], ink: [60, 24, 90], paper: WHITE },
  muzik: { main: [120, 40, 200], accent: [60, 240, 220], ink: [24, 10, 44], paper: WHITE },
  yemek: { main: [220, 100, 40], accent: [255, 214, 120], ink: [60, 28, 12], paper: WHITE },
  gezi: { main: [16, 140, 150], accent: [255, 170, 90], ink: [8, 44, 52], paper: WHITE },
  doga: { main: [60, 130, 50], accent: [190, 230, 110], ink: [18, 40, 16], paper: WHITE },
  bilim: { main: [24, 48, 120], accent: [90, 220, 255], ink: [8, 12, 36], paper: WHITE },
  tarih: { main: [128, 92, 52], accent: [236, 204, 140], ink: [44, 30, 18], paper: [250, 240, 220] },
  yarisma: { main: [100, 30, 150], accent: [255, 200, 40], ink: [30, 10, 50], paper: WHITE },
  talk_show: { main: [40, 50, 90], accent: [250, 150, 80], ink: [16, 18, 34], paper: WHITE },
  komedi: { main: [230, 180, 20], accent: [230, 60, 60], ink: [50, 30, 10], paper: WHITE },
  reality: { main: [220, 60, 140], accent: [255, 230, 90], ink: [50, 12, 34], paper: WHITE },
  hava_durumu: { main: [30, 110, 200], accent: [255, 210, 60], ink: [10, 30, 60], paper: WHITE },
};

const C = {
  sea: [36, 120, 186] as Rgb,
  deep: [10, 40, 80] as Rgb,
  grass: [92, 170, 70] as Rgb,
  dark: [44, 96, 44] as Rgb,
  sand: [226, 196, 128] as Rgb,
  wood: [168, 112, 64] as Rgb,
  brick: [190, 90, 70] as Rgb,
  stone: [200, 190, 170] as Rgb,
  snow: [240, 246, 252] as Rgb,
  red: [220, 60, 60] as Rgb,
  blue: [60, 110, 220] as Rgb,
  yellow: [250, 210, 60] as Rgb,
  orange: [250, 150, 40] as Rgb,
  pink: [250, 140, 190] as Rgb,
  purple: [150, 80, 200] as Rgb,
  grey: [120, 128, 140] as Rgb,
  night: [14, 18, 40] as Rgb,
  dusk: [250, 140, 90] as Rgb,
  steel: [170, 180, 196] as Rgb,
};

type Paint = (f: Frame) => void;

function studio(f: Frame, back: Rgb, desk: Rgb): void {
  sky(f.r, mix(back, INK, 0.2), back);
  for (let x = 0; x < f.r.w; x += 16) f.r.rect(x, 0, 1, f.r.h, mix(back, WHITE, 0.08));
  for (let y = 4; y < f.r.h; y += 12) f.r.rect(0, y, f.r.w, 1, mix(back, WHITE, 0.08));
  f.r.rect(0, 44, f.r.w, 28, mix(desk, INK, 0.5));
  f.r.rect(14, 40, 58, 10, desk);
  f.r.rect(14, 40, 58, 1, mix(desk, WHITE, 0.4));
}

const news = (two: boolean): Paint => (f) => {
  const L = LOOKS.haber;
  studio(f, two ? [40, 70, 130] : [20, 34, 80], L.main);
  f.r.rect(78, 12, 44, 26, L.ink);
  f.r.rect(78, 12, 44, 1, L.accent);
  const k = Math.floor(f.t / 5);
  const icon = k % 3;
  if (icon === 0) for (let i = 0; i < 4; i++) f.r.rect(84 + i * 9, 30 - (4 + ((k + i) % 4) * 3), 6, 4 + ((k + i) % 4) * 3, L.accent);
  if (icon === 1) {
    f.r.rect(92, 18, 16, 12, C.steel);
    f.r.rect(95, 21, 3, 3, INK);
    f.r.rect(102, 21, 3, 3, INK);
    f.r.rect(96, 26, 8, 1, INK);
  }
  if (icon === 2) for (let i = 0; i < 3; i++) f.r.rect(84 + i * 12, 18, 9, 14, mix(L.accent, WHITE, i * 0.25));
  person(f.r, two ? 22 : 34, 25, { shirt: [40, 60, 110], skin: SKIN[0], hair: HAIR[0], pose: "talk", t: f.t, scale: 2 });
  if (two) person(f.r, 48, 25, { shirt: [140, 40, 60], skin: SKIN[1], hair: HAIR[2], pose: loop(f.t, 6) < 0.5 ? "stand" : "talk", t: f.t, scale: 2 });
  const head = f.lines.length ? f.lines[k % f.lines.length] : "";
  if (head) {
    const s = fit(upper(head, f.lang), f.r.w - 10);
    card(f, 2, 52, f.r.w - 4, 9, L);
    text(f.r, 5, 54, s, WHITE);
  }
  ticker(f, f.lines, L);
};

const film = {
  star: ((f) => {
    sky(f.r, C.night, [30, 20, 60]);
    stars(f.r, 70, 3, f.t * 30);
    f.r.disc(100, 26, 14, [180, 110, 80]);
    f.r.rect(88, 22, 24, 2, [150, 90, 70]);
    const y = 34 + wave(f.t, 3) * 6;
    const x = 20 + loop(f.t, 8) * 40;
    f.r.sprite(x, y, ["..##....", ".####...", "########", ".####...", "..##...."], { "#": C.steel });
    f.r.rect(x - 4, y + 2, 4, 1, C.orange);
    if (loop(f.t, 1) < 0.3) f.r.rect(x + 10, y + 2, 8 + loop(f.t, 1) * 60, 1, C.red);
  }) as Paint,
  robot: ((f) => {
    sky(f.r, C.night, [40, 40, 80]);
    for (let k = 0; k < 9; k++) {
      const h = 18 + hash(k + 40) * 26;
      const x = k * 15;
      f.r.rect(x, 64 - h, 13, h, [30, 34, 60]);
      for (let j = 0; j < h - 6; j += 5) for (let i = 2; i < 11; i += 4) if (hash(k * 31 + j + i) > 0.55) f.r.rect(x + i, 64 - h + 3 + j, 2, 2, C.yellow);
    }
    f.r.rect(0, 64, f.r.w, 8, [20, 22, 30]);
    const x = loop(f.t, 10) * (f.r.w + 20) - 10;
    const beam = Math.round(60 + wave(f.t, 5) * 40);
    for (let k = 0; k < 30; k++) f.r.rect(beam - k / 2, 64 - k * 2, k + 1, 2, [250, 250, 200], 0.12);
    f.r.sprite(x, 52, [".###.", ".#.#.", "#####", "#####", ".#.#.", ".#.#."], { "#": [200, 210, 220] }, false);
    f.r.set(x + 2, 51, C.red);
  }) as Paint,
  train: ((f) => {
    sky(f.r, [20, 26, 60], [60, 50, 100]);
    f.r.disc(24, 16, 6, [240, 236, 200]);
    stars(f.r, 30, 9, 0, 40);
    hills(f.r, 52, 6, 30, f.t * 8, [30, 40, 60]);
    f.r.rect(0, 58, f.r.w, 2, C.grey);
    const x = ((f.t * 20) % (f.r.w + 90)) - 90;
    for (let k = 0; k < 4; k++) {
      f.r.rect(x + k * 22, 48, 20, 10, [60, 30, 40]);
      for (let i = 0; i < 3; i++) f.r.rect(x + k * 22 + 3 + i * 6, 50, 4, 3, C.yellow);
    }
    f.r.rect(x + 88, 46, 12, 12, [40, 20, 30]);
    hills(f.r, 66, 3, 14, f.t * 40, [16, 20, 30]);
  }) as Paint,
};

const series = {
  island: ((f) => {
    sky(f.r, [250, 160, 110], [250, 210, 150], 44);
    sun(f.r, 98, 38, 9, [255, 230, 150]);
    f.r.rect(0, 44, f.r.w, 28, C.sea);
    for (let k = 0; k < 6; k++) f.r.rect(((k * 23 + f.t * 6) % f.r.w), 48 + k * 4, 8, 1, mix(C.sea, WHITE, 0.4));
    f.r.rect(10, 40, 60, 10, C.sand);
    f.r.rect(22, 26, 22, 14, [240, 230, 210]);
    f.r.rect(20, 22, 26, 4, C.brick);
    f.r.rect(30, 32, 6, 8, C.wood);
    f.r.rect(56, 22, 2, 18, C.wood);
    f.r.rect(50, 20, 14, 3, C.dark);
    const a = loop(f.t, 5) < 0.5;
    person(f.r, 8, 31, { shirt: C.blue, pose: a ? "talk" : "stand", t: f.t });
    person(f.r, 46, 31, { shirt: C.pink, skin: SKIN[1], hair: HAIR[1], pose: a ? "stand" : "talk", t: f.t });
    bubble(f.r, a ? 4 : 40, 22, 14);
  }) as Paint,
  flats: ((f) => {
    sky(f.r, [120, 170, 230], [190, 220, 250]);
    f.r.rect(16, 6, 96, 66, [210, 170, 140]);
    for (let j = 0; j < 4; j++)
      for (let i = 0; i < 4; i++) {
        const x = 22 + i * 23;
        const y = 10 + j * 15;
        const on = hash(i + j * 4 + Math.floor(f.t / 2.5)) > 0.4;
        f.r.rect(x, y, 16, 11, on ? [255, 230, 150] : [60, 80, 110]);
        f.r.rect(x + 7, y, 1, 11, [230, 230, 230]);
        if (on && (i + j) % 2 === 0) person(f.r, x + 5, y + 2, { shirt: i % 2 ? C.red : C.blue, skin: SKIN[(i + j) % 4], hair: HAIR[j % 4], pose: "wave", t: f.t + i });
      }
  }) as Paint,
};

const doc = {
  ocean: ((f) => {
    sky(f.r, [48, 150, 200], C.deep);
    for (let k = 0; k < 5; k++) {
      const x = k * 30 + wave(f.t + k, 7) * 4;
      for (let y = 0; y < f.r.h; y++) f.r.rect(x + y * 0.5, y, 6, 1, WHITE, 0.06);
    }
    const wx = 110 - loop(f.t, 14) * 150;
    f.r.sprite(wx, 26 + wave(f.t, 6) * 2, ["....######......", "..##########...#", "################", "################", "..############.#", "....######......"], { "#": [70, 96, 130] });
    f.r.rect(wx + 4, 33 + wave(f.t, 6) * 2, 10, 2, [200, 214, 228]);
    f.r.set(wx + 3, 28 + wave(f.t, 6) * 2, INK);
    for (let k = 0; k < 6; k++) {
      const x = (hash(k) * 140 + f.t * (6 + k)) % 150 - 10;
      f.r.sprite(x, 12 + hash(k + 5) * 46, ["#.##", "####", "#.##"], { "#": [C.orange, C.yellow, C.pink][k % 3] });
    }
    for (let k = 0; k < 8; k++) f.r.set((k * 17 + 5) % f.r.w, f.r.h - 1 - ((f.t * 8 + k * 9) % f.r.h), WHITE, 0.7);
    f.r.rect(0, 66, f.r.w, 6, C.sand);
    for (const x of [6, 20, 100, 116]) for (let k = 0; k < 4 + (x % 3); k++) f.r.rect(x + (Math.floor(f.t * 2 + k) % 2), 64 - k * 4, 2, 4, [40, 130, 90]);
  }) as Paint,
  mountains: ((f) => {
    sky(f.r, [110, 170, 230], [200, 226, 246]);
    for (let k = 0; k < 3; k++) cloud(f.r, ((k * 50 + f.t * 3) % 170) - 30, 6 + k * 5, 2);
    const peak = (cx: number, h: number, c: Rgb) => {
      for (let y = 0; y < h; y += 2) {
        const w = y * 1.3;
        f.r.rect(cx - w / 2, 60 - h + y, w, 2, y < h * 0.25 ? C.snow : c);
      }
    };
    peak(36, 44, [100, 110, 130]);
    peak(84, 52, [90, 100, 120]);
    peak(120, 36, [110, 120, 140]);
    f.r.rect(0, 60, f.r.w, 12, C.dark);
    const ex = loop(f.t, 12) * 150 - 10;
    f.r.sprite(ex, 20 + wave(f.t, 4) * 3, ["#.....#", ".#...#.", "..###..", "...#..."], { "#": [60, 40, 30] });
  }) as Paint,
  birds: ((f) => {
    sky(f.r, [250, 190, 130], [130, 170, 220], 48);
    f.r.rect(0, 48, f.r.w, 24, [150, 180, 90]);
    for (let k = 0; k < 8; k++) f.r.rect(0, 50 + k * 3, f.r.w, 1, mix([150, 180, 90], [110, 150, 60], (k % 2) * 1));
    const cx = loop(f.t, 12) * 180 - 30;
    for (let k = 0; k < 7; k++) {
      const side = k % 2 ? 1 : -1;
      const n = Math.ceil(k / 2);
      const x = cx - n * 6;
      const y = 22 + side * n * 3;
      const up = loop(f.t + k * 0.1, 0.6) < 0.5;
      f.r.sprite(x, y, up ? ["#...#", ".#.#.", "..#.."] : [".....", "##.##", "..#.."], { "#": INK });
    }
  }) as Paint,
};

const sports = {
  match: ((f) => {
    const L = LOOKS.spor;
    for (let k = 0; k < 8; k++) f.r.rect(0, 12 + k * 8, f.r.w, 8, k % 2 ? [60, 160, 70] : [70, 175, 80]);
    sky(f.r, [40, 40, 60], [70, 70, 90], 12);
    for (let x = 0; x < f.r.w; x += 3) f.r.rect(x, 2 + (x % 2), 2, 2, [180 + (x % 5) * 10, 120, 120]);
    f.r.rect(4, 14, 120, 1, WHITE);
    f.r.rect(4, 70, 120, 1, WHITE);
    f.r.rect(64, 14, 1, 57, WHITE);
    f.r.disc(64, 42, 9, WHITE);
    f.r.disc(64, 42, 8, [66, 168, 76]);
    f.r.rect(4, 32, 1, 20, WHITE);
    f.r.rect(123, 32, 1, 20, WHITE);
    const bx = 64 + Math.sin(f.t * 0.9) * 40;
    const by = 42 + Math.sin(f.t * 1.7) * 16;
    for (let k = 0; k < 6; k++) {
      const red = k < 3;
      const x = bx + Math.sin(f.t * 1.3 + k * 2.1) * (14 + k * 3) + (red ? -8 : 8);
      const y = by + Math.cos(f.t * 1.1 + k * 1.7) * (8 + k * 2);
      f.r.rect(x, y, 2, 3, red ? C.red : C.blue);
      f.r.set(x, y - 1, SKIN[k % 4]);
    }
    f.r.rect(bx, by, 2, 2, WHITE);
    const goals = Math.floor(f.t / 40) % 3;
    const sc = `${upper(f.lang === "tr" ? "Ev" : "Home", f.lang)} ${1 + goals}-${goals % 2} ${upper(f.lang === "tr" ? "Dep" : "Away", f.lang)}`;
    const sx = Math.round((f.r.w - textWidth(sc)) / 2);
    f.r.rect(sx - 3, 14, textWidth(sc) + 6, 9, L.ink);
    text(f.r, sx, 16, sc, L.accent);
  }) as Paint,
  basket: ((f) => {
    sky(f.r, [30, 30, 50], [60, 60, 80], 30);
    f.r.rect(0, 30, f.r.w, 42, [200, 150, 90]);
    for (let k = 0; k < 6; k++) f.r.rect(0, 32 + k * 7, f.r.w, 1, [180, 130, 80]);
    f.r.rect(104, 10, 2, 40, C.grey);
    f.r.rect(96, 10, 16, 10, WHITE);
    f.r.rect(98, 20, 8, 1, C.orange);
    const k = loop(f.t, 3);
    const x = 40 + k * 60;
    const y = 40 - Math.sin(k * Math.PI) * 32;
    person(f.r, 32, 36, { shirt: C.purple, skin: SKIN[2], hair: HAIR[2], pose: k < 0.15 ? "wave" : "stand", t: f.t, scale: 2 });
    f.r.disc(x, y, 2, C.orange);
  }) as Paint,
  cycle: ((f) => {
    sky(f.r, [120, 180, 240], [210, 230, 250], 50);
    hills(f.r, 40, 8, 40, f.t * 6, [110, 160, 90]);
    f.r.rect(0, 50, f.r.w, 10, [80, 84, 92]);
    for (let k = 0; k < 8; k++) f.r.rect(((k * 20 - f.t * 30) % 160 + 160) % 160 - 16, 54, 8, 1, WHITE);
    for (let k = 0; k < 4; k++) {
      const x = 20 + k * 22 + wave(f.t + k, 4) * 4;
      const c = [C.yellow, C.red, C.blue, C.pink][k];
      for (const wx of [x, x + 10]) {
        f.r.disc(wx, 50, 3, INK);
        f.r.disc(wx, 50, 2, [80, 84, 92]);
      }
      f.r.rect(x, 46, 10, 1, c);
      f.r.rect(x + 3, 42, 4, 4, c);
      f.r.rect(x + 6, 39, 3, 3, SKIN[k % 4]);
    }
    f.r.rect(0, 60, f.r.w, 12, [90, 150, 80]);
  }) as Paint,
};

const cartoon = {
  cat: ((f) => {
    sky(f.r, [130, 220, 250], [200, 240, 255], 52);
    f.r.rect(0, 52, f.r.w, 20, [120, 220, 110]);
    for (let k = 0; k < 3; k++) cloud(f.r, ((k * 47 + f.t * 4) % 170) - 30, 8 + k * 6, 2);
    const k = loop(f.t, 5);
    const x = 4 + k * 96;
    const y = 30 - Math.abs(Math.sin(k * Math.PI * 4)) * 10;
    f.r.sprite(x, y, ["#...#.", "#####.", "#.#.##", "######", "######", ".#..#."], { "#": C.orange }, false, 3);
    f.r.rect(x + 6, y + 6, 2, 2, INK);
    f.r.rect(x + 12, y + 6, 2, 2, INK);
    f.r.disc(x + 26 + wave(f.t, 1) * 3, 48, 4, C.pink);
    f.r.rect(x + 22 + wave(f.t, 1) * 3, 48, 4, 1, C.pink);
  }) as Paint,
  rabbit: ((f) => {
    sky(f.r, [250, 220, 240], [220, 240, 255], 50);
    sun(f.r, 108, 14, 6, C.yellow);
    f.r.rect(0, 50, f.r.w, 22, [150, 210, 100]);
    for (let k = 0; k < 8; k++) {
      f.r.rect(8 + k * 15, 56, 3, 6, C.orange);
      f.r.rect(7 + k * 15, 52, 5, 4, [70, 170, 70]);
    }
    const k = loop(f.t, 7);
    const x = k * 150 - 20;
    const hop = Math.abs(Math.sin(f.t * 4)) * 10;
    f.r.sprite(x, 26 - hop, [".#.#.", ".#.#.", "#####", "#.#.#", "#####", ".###."], { "#": WHITE }, false, 3);
    f.r.rect(x + 6, 35 - hop, 3, 2, C.pink);
  }) as Paint,
};

const music = {
  stage: ((f) => {
    sky(f.r, [20, 10, 40], [60, 20, 80]);
    for (let k = 0; k < 3; k++) {
      const a = wave(f.t + k, 3 + k) * 30;
      for (let j = 0; j < 40; j++) f.r.rect(30 + k * 34 + a * (j / 40) - j / 3, j, 1 + j / 1.5, 1, [C.pink, C.yellow, [60, 240, 220] as Rgb][k], 0.15);
    }
    f.r.rect(0, 46, f.r.w, 4, [80, 60, 100]);
    for (let k = 0; k < 3; k++) person(f.r, 36 + k * 22, 28, { shirt: [C.purple, C.red, C.blue][k], skin: SKIN[k], hair: HAIR[k], pose: loop(f.t + k * 0.3, 0.8) < 0.5 ? "wave" : "stand", t: f.t, scale: 2 });
    for (let x = 0; x < f.r.w; x += 5) f.r.disc(x + 2, 62 + (loop(f.t * 2 + x * 0.13, 1) < 0.5 ? 0 : -2), 2.5, [30, 20, 40]);
  }) as Paint,
  chart: ((f) => {
    const L = LOOKS.muzik;
    sky(f.r, L.ink, [50, 20, 80]);
    const n = 16;
    for (let k = 0; k < n; k++) {
      const h = 6 + Math.abs(Math.sin(f.t * (2 + (k % 5)) + k)) * 40;
      for (let y = 0; y < h; y += 3) f.r.rect(10 + k * 7, 64 - y, 5, 2, mix(L.accent, C.pink, y / 46));
    }
    f.r.disc(112, 18, 10, INK);
    f.r.disc(112, 18, 3, L.accent);
    const a = f.t * 4;
    f.r.set(112 + Math.cos(a) * 7, 18 + Math.sin(a) * 7, WHITE);
  }) as Paint,
};

const cooking = {
  kitchen: ((f) => {
    sky(f.r, [250, 236, 210], [240, 220, 190]);
    for (let x = 0; x < f.r.w; x += 8) for (let y = 0; y < 40; y += 8) f.r.rect(x + ((y / 8) % 2) * 4, y, 7, 7, [244, 232, 214]);
    f.r.rect(0, 46, f.r.w, 26, C.wood);
    f.r.rect(0, 46, f.r.w, 2, [200, 150, 100]);
    f.r.rect(60, 38, 22, 9, C.grey);
    f.r.rect(58, 38, 26, 2, C.steel);
    for (let k = 0; k < 4; k++) f.r.rect(64 + k * 5 + wave(f.t + k, 2) * 2, 30 - loop(f.t + k * 0.4, 1.6) * 16, 2, 2, WHITE, 0.6);
    person(f.r, 32, 22, { shirt: WHITE, skin: SKIN[1], hair: WHITE, pose: "talk", t: f.t, scale: 2 });
    f.r.rect(52 + wave(f.t, 1) * 3, 30, 1, 10, C.wood);
    for (let k = 0; k < 3; k++) f.r.disc(96 + k * 9, 44, 3, [C.red, C.orange, [120, 200, 80] as Rgb][k]);
  }) as Paint,
  cake: ((f) => {
    sky(f.r, [255, 220, 230], [250, 200, 220]);
    f.r.rect(0, 56, f.r.w, 16, [240, 240, 240]);
    const layers = Math.min(4, Math.floor(loop(f.t, 10) * 5) + 1);
    const cols: Rgb[] = [[150, 90, 60], WHITE, C.pink, [150, 90, 60]];
    for (let k = 0; k < layers; k++) f.r.rect(44 + k * 3, 50 - k * 7, 40 - k * 6, 7, cols[k]);
    if (layers === 4)
      for (let k = 0; k < 3; k++) {
        f.r.rect(56 + k * 7, 22, 1, 7, WHITE);
        if (loop(f.t + k * 0.2, 0.5) < 0.6) f.r.set(56 + k * 7, 21, C.yellow);
      }
    for (let k = 0; k < 10; k++) f.r.set(40 + hash(k) * 50, 10 + ((f.t * 12 + k * 7) % 40), [C.yellow, C.blue, C.red][k % 3]);
  }) as Paint,
};

const travel = {
  road: ((f) => {
    sky(f.r, [120, 200, 250], [220, 240, 255], 36);
    f.r.rect(0, 36, f.r.w, 36, C.sea);
    hills(f.r, 40, 6, 50, f.t * 4, [200, 180, 120]);
    f.r.rect(0, 50, f.r.w, 22, [210, 190, 130]);
    f.r.rect(0, 54, f.r.w, 8, [80, 84, 92]);
    for (let k = 0; k < 8; k++) f.r.rect(((k * 20 - f.t * 40) % 160 + 160) % 160 - 16, 57, 8, 1, WHITE);
    f.r.rect(50, 48, 18, 6, C.red);
    f.r.rect(54, 45, 10, 3, [180, 220, 250]);
    f.r.disc(54, 54, 2, INK);
    f.r.disc(64, 54, 2, INK);
    const sx = ((-f.t * 40) % 200) + 160;
    f.r.rect(sx, 40, 1, 12, C.grey);
    f.r.rect(sx - 6, 38, 14, 4, [40, 140, 70]);
  }) as Paint,
  harbour: ((f) => {
    sky(f.r, [140, 200, 250], [220, 240, 255], 36);
    const houses: Rgb[] = [C.yellow, C.pink, C.blue, C.orange, WHITE, C.red];
    for (let k = 0; k < 8; k++) {
      f.r.rect(k * 16, 18 + (k % 3) * 3, 15, 18, houses[k % houses.length]);
      f.r.rect(k * 16, 16 + (k % 3) * 3, 15, 3, C.brick);
      f.r.rect(k * 16 + 6, 26 + (k % 3) * 3, 3, 4, INK);
    }
    f.r.rect(0, 36, f.r.w, 36, C.sea);
    for (let k = 0; k < 3; k++) {
      const x = 14 + k * 40;
      const y = 46 + k * 7 + wave(f.t + k, 3) * 1.5;
      f.r.rect(x, y, 20, 4, [C.red, WHITE, C.yellow][k]);
      f.r.rect(x + 9, y - 10, 1, 10, C.wood);
      f.r.rect(x + 10, y - 9, 6, 7, WHITE);
    }
    const gx = loop(f.t, 7) * 150 - 10;
    f.r.sprite(gx, 8 + wave(f.t, 2) * 2, loop(f.t, 0.5) < 0.5 ? ["#...#", ".#.#.", "..#.."] : [".....", "##.##", "..#.."], { "#": WHITE });
  }) as Paint,
};

const nature = {
  forest: ((f) => {
    const k = loop(f.t, 16);
    sky(f.r, mix([250, 170, 120], [140, 200, 250], k), [230, 230, 200]);
    sun(f.r, 100, 40 - k * 26, 7, [255, 236, 160]);
    for (let j = 0; j < 2; j++)
      for (let i = 0; i < 8; i++) {
        const x = i * 17 + j * 8 - 4;
        const h = 20 + hash(i + j * 9) * 16;
        const c: Rgb = j ? C.dark : [70, 140, 70];
        f.r.rect(x + 5, 58, 3, 6, C.wood);
        for (let y = 0; y < h; y += 2) {
          const w = 2 + Math.round((y / h) * 12);
          f.r.rect(x + 6 - w / 2, 58 - h + y, w, 2, c);
        }
      }
    f.r.rect(0, 64, f.r.w, 8, [90, 140, 60]);
    const dx = loop(f.t, 14) * 150 - 12;
    f.r.sprite(dx, 54, ["#.#....", ".#.....", "######.", ".#####.", ".#...#."], { "#": [150, 100, 60] });
  }) as Paint,
  savanna: ((f) => {
    sky(f.r, [250, 150, 80], [250, 210, 120], 50);
    sun(f.r, 30, 44, 10, [255, 220, 120]);
    f.r.rect(0, 50, f.r.w, 22, [210, 170, 80]);
    for (const x of [86, 18]) {
      f.r.rect(x, 34, 2, 16, [90, 60, 40]);
      f.r.rect(x - 10, 30, 22, 4, [80, 100, 40]);
    }
    const gx = 120 - loop(f.t, 18) * 160;
    f.r.sprite(gx, 30, ["##......", ".#......", ".#......", ".#......", ".######.", ".######.", ".#....#.", ".#....#."], { "#": [220, 170, 70] });
    for (let k = 0; k < 6; k++) f.r.set(gx + 2 + k, 34 + (k % 2) * 2, [150, 100, 40]);
    const ex = loop(f.t, 22) * 180 - 30;
    f.r.sprite(ex, 42, [".#####..", "########", "########", "#.#..#.#", "#.#..#.#"], { "#": [130, 130, 140] });
  }) as Paint,
};

const science = {
  planets: ((f) => {
    sky(f.r, [6, 8, 24], [16, 20, 50]);
    stars(f.r, 40, 21);
    sun(f.r, 64, 36, 6, C.yellow);
    const orbit: [number, number, Rgb, number][] = [
      [12, 2, [180, 160, 150], 2.4],
      [20, 2, [230, 180, 120], 4],
      [29, 3, [80, 150, 230], 6],
      [38, 2, [220, 100, 70], 9],
      [50, 4, [220, 190, 140], 16],
    ];
    for (const [rad, size, c, per] of orbit) {
      for (let a = 0; a < 64; a++) f.r.set(64 + Math.cos((a / 64) * Math.PI * 2) * rad, 36 + Math.sin((a / 64) * Math.PI * 2) * rad * 0.45, WHITE, 0.15);
      const a = (f.t / per) * Math.PI * 2;
      f.r.disc(64 + Math.cos(a) * rad, 36 + Math.sin(a) * rad * 0.45, size, c);
    }
  }) as Paint,
  atom: ((f) => {
    const L = LOOKS.bilim;
    sky(f.r, L.ink, [20, 30, 70]);
    for (let k = 0; k < 6; k++) f.r.disc(62 + (k % 3) * 3, 34 + Math.floor(k / 3) * 3, 2, k % 2 ? C.red : C.steel);
    for (let k = 0; k < 3; k++) {
      const tilt = (k * Math.PI) / 3;
      for (let a = 0; a < 80; a++) {
        const u = (a / 80) * Math.PI * 2;
        const x = Math.cos(u) * 40;
        const y = Math.sin(u) * 12;
        f.r.set(64 + x * Math.cos(tilt) - y * Math.sin(tilt), 36 + x * Math.sin(tilt) + y * Math.cos(tilt), L.accent, 0.25);
      }
      const u = f.t * (1.5 + k * 0.4) + k;
      const x = Math.cos(u) * 40;
      const y = Math.sin(u) * 12;
      f.r.disc(64 + x * Math.cos(tilt) - y * Math.sin(tilt), 36 + x * Math.sin(tilt) + y * Math.cos(tilt), 2, L.accent);
    }
  }) as Paint,
};

const history = {
  cities: ((f) => {
    const L = LOOKS.tarih;
    sky(f.r, [236, 214, 170], [210, 180, 130]);
    const pan = (f.t * 4) % 40;
    f.r.rect(0, 58, f.r.w, 14, [180, 150, 100]);
    for (let k = -1; k < 8; k++) {
      const x = k * 20 - pan;
      f.r.rect(x, 22, 6, 36, C.stone);
      f.r.rect(x - 1, 20, 8, 2, mix(C.stone, L.main, 0.3));
      f.r.rect(x - 1, 56, 8, 2, mix(C.stone, L.main, 0.3));
    }
    f.r.rect(0, 12, f.r.w, 8, mix(C.stone, L.main, 0.2));
    for (let x = 0; x < f.r.w; x += 2) f.r.set(x, 12 + ((x * 7) % 8), mix(C.stone, L.main, 0.4));
  }) as Paint,
  pyramids: ((f) => {
    sky(f.r, [250, 200, 130], [250, 230, 180], 50);
    sun(f.r, 100, 16, 7, [255, 240, 190]);
    f.r.rect(0, 50, f.r.w, 22, C.sand);
    const pyr = (cx: number, h: number) => {
      for (let y = 0; y < h; y += 2) f.r.rect(cx - y, 50 - h + y, y * 2 + 1, 2, y % 4 ? [210, 170, 100] : [190, 150, 90]);
    };
    pyr(40, 30);
    pyr(78, 22);
    pyr(104, 14);
    const cx = 130 - loop(f.t, 20) * 170;
    f.r.sprite(cx, 52, ["..##....", ".####.##", "########", ".#.#..#.", ".#.#..#."], { "#": [150, 100, 50] });
  }) as Paint,
};

const quiz = {
  ask: ((f) => {
    const L = LOOKS.yarisma;
    sky(f.r, L.ink, [60, 20, 90]);
    card(f, 14, 12, 100, 14, L);
    centred(f.r, 16, "?  ?  ?", L.accent);
    const lit = Math.floor(f.t / 2.5) % 4;
    ["A", "B", "C", "D"].forEach((s, k) => {
      const x = 14 + (k % 2) * 52;
      const y = 30 + Math.floor(k / 2) * 12;
      f.r.rect(x, y, 48, 10, k === lit ? L.accent : L.main);
      text(f.r, x + 3, y + 3, s, k === lit ? INK : WHITE);
      f.r.rect(x + 10, y + 4, 20 + ((k * 7) % 12), 2, k === lit ? INK : mix(WHITE, L.main, 0.4));
    });
    for (let k = 0; k < 3; k++) {
      f.r.rect(20 + k * 36, 62, 16, 10, L.main);
      f.r.rect(20 + k * 36, 62, 16, 1, L.accent);
    }
  }) as Paint,
  wheel: ((f) => {
    const L = LOOKS.yarisma;
    sky(f.r, [40, 10, 60], L.ink);
    const cols: Rgb[] = [C.red, C.yellow, C.blue, C.pink, [80, 200, 120], C.orange, C.purple, WHITE];
    const spin = f.t * (1 + 3 * Math.max(0, 1 - loop(f.t, 8) * 1.6));
    for (let y = -26; y <= 26; y++)
      for (let x = -26; x <= 26; x++) {
        const d = Math.hypot(x, y);
        if (d > 26) continue;
        const a = (Math.atan2(y, x) + spin + Math.PI * 4) % (Math.PI * 2);
        f.r.set(64 + x, 38 + y, d < 4 ? L.accent : cols[Math.floor((a / (Math.PI * 2)) * cols.length)]);
      }
    f.r.rect(62, 8, 5, 5, L.accent);
    for (let k = 0; k < 10; k++) if (loop(f.t + k * 0.1, 1) < 0.5) f.r.set(6 + k * 12, 4, L.accent);
  }) as Paint,
};

const talk = {
  night: ((f) => {
    const L = LOOKS.talk_show;
    sky(f.r, [10, 14, 40], [30, 30, 70], 46);
    for (let k = 0; k < 10; k++) {
      const h = 10 + hash(k + 70) * 20;
      f.r.rect(k * 13, 46 - h, 12, h, [24, 28, 60]);
      for (let j = 3; j < h; j += 4) if (hash(k + j * 3) > 0.5) f.r.set(k * 13 + 4, 46 - h + j, C.yellow);
    }
    f.r.rect(0, 46, f.r.w, 26, [90, 50, 40]);
    f.r.rect(18, 42, 30, 12, C.wood);
    person(f.r, 26, 26, { shirt: [30, 30, 40], pose: loop(f.t, 6) < 0.5 ? "talk" : "stand", t: f.t, scale: 2 });
    f.r.rect(70, 46, 40, 6, L.main);
    f.r.rect(70, 40, 4, 12, L.main);
    person(f.r, 84, 28, { shirt: C.orange, skin: SKIN[2], hair: HAIR[3], pose: loop(f.t, 6) < 0.5 ? "sit" : "talk", t: f.t, scale: 2 });
    f.r.rect(52, 40, 3, 4, WHITE);
  }) as Paint,
  morning: ((f) => {
    sky(f.r, [250, 230, 180], [250, 210, 160]);
    f.r.rect(10, 8, 40, 26, [180, 220, 250]);
    f.r.rect(29, 8, 2, 26, WHITE);
    f.r.rect(10, 20, 40, 2, WHITE);
    sun(f.r, 40, 16, 4, C.yellow);
    f.r.rect(0, 50, f.r.w, 22, [200, 160, 120]);
    f.r.rect(54, 40, 60, 12, [240, 130, 90]);
    f.r.rect(54, 34, 60, 6, [220, 110, 80]);
    person(f.r, 62, 24, { shirt: C.blue, skin: SKIN[0], hair: HAIR[1], pose: loop(f.t, 5) < 0.5 ? "talk" : "sit", t: f.t, scale: 2 });
    person(f.r, 88, 24, { shirt: [250, 250, 250], skin: SKIN[3], hair: HAIR[3], pose: loop(f.t, 5) < 0.5 ? "sit" : "talk", t: f.t, scale: 2 });
    f.r.rect(70, 54, 18, 3, C.wood);
    for (let k = 0; k < 2; k++) {
      f.r.rect(72 + k * 10, 50, 3, 4, WHITE);
      f.r.set(73 + k * 10 + wave(f.t + k, 2), 47 - loop(f.t + k, 1.5) * 4, WHITE);
    }
  }) as Paint,
};

const comedy = {
  stage: ((f) => {
    sky(f.r, [100, 20, 30], [160, 30, 40], 50);
    for (let x = 0; x < f.r.w; x += 6) f.r.rect(x, 0, 3, 50, [130, 20, 30]);
    for (let j = 0; j < 30; j++) f.r.rect(64 - j * 0.8, j + 10, j * 1.6, 1, [255, 250, 200], 0.18);
    f.r.rect(0, 50, f.r.w, 22, [40, 30, 30]);
    person(f.r, 58, 26, { shirt: C.yellow, skin: SKIN[1], hair: HAIR[0], pose: loop(f.t, 2) < 0.5 ? "wave" : "talk", t: f.t, scale: 2 });
    f.r.rect(72, 34, 1, 16, C.grey);
    f.r.disc(72, 33, 1.5, INK);
    for (let x = 4; x < f.r.w; x += 9) f.r.disc(x, 66 + (loop(f.t * 1.5 + x * 0.07, 1) < 0.3 ? -2 : 0), 3, [24, 20, 24]);
    if (loop(f.t, 4) > 0.6) {
      const s = upper(f.lang === "tr" ? "Ha ha!" : "Ha ha!", f.lang);
      text(f.r, 14 + (Math.floor(f.t) % 3) * 30, 54, s, C.yellow);
    }
  }) as Paint,
  chef: ((f) => {
    sky(f.r, [250, 240, 220], [240, 220, 200]);
    for (let x = 0; x < f.r.w; x += 8) for (let y = 0; y < 44; y += 8) f.r.rect(x + ((y / 8) % 2) * 4, y, 7, 7, [246, 234, 216]);
    f.r.rect(0, 50, f.r.w, 22, C.wood);
    f.r.rect(0, 50, f.r.w, 2, [200, 150, 100]);
    const sway = Math.round(wave(f.t, 5) * 24);
    person(f.r, 54 + sway, 26, { shirt: WHITE, skin: SKIN[0], hair: WHITE, pose: "wave", t: f.t, scale: 2 });
    const k = loop(f.t, 2.4);
    const y = 24 - Math.sin(k * Math.PI) * 18;
    const land = k > 0.9;
    f.r.rect(64 + sway + (land ? -6 : 6), land ? 22 : y, 8, 2, C.yellow);
    f.r.rect(66 + sway, 36, 10, 2, C.grey);
    f.r.rect(76 + sway, 36, 5, 1, INK);
    if (land) text(f.r, 80 + sway, 16, "!", C.red);
    for (let k2 = 0; k2 < 3; k2++) f.r.disc(16 + k2 * 10, 47, 3, [C.red, C.orange, [120, 200, 80] as Rgb][k2]);
  }) as Paint,
};

const reality = {
  island: ((f) => {
    sky(f.r, [20, 30, 70], [70, 60, 120], 40);
    stars(f.r, 25, 31, 0, 30);
    f.r.rect(0, 40, f.r.w, 12, [30, 70, 130]);
    f.r.rect(0, 52, f.r.w, 20, [200, 170, 110]);
    const fl = (k: number) => 4 + Math.abs(Math.sin(f.t * 7 + k)) * 4;
    f.r.rect(60, 60, 10, 2, C.wood);
    for (let k = 0; k < 3; k++) f.r.rect(61 + k * 3, 60 - fl(k), 2, fl(k), [C.orange, C.yellow, C.red][k]);
    for (let k = 0; k < 4; k++) {
      const x = [38, 48, 78, 88][k];
      person(f.r, x, 50, { shirt: [C.pink, C.blue, C.yellow, [80, 200, 120] as Rgb][k], skin: SKIN[k], hair: HAIR[k], pose: Math.floor(f.t / 3) % 4 === k ? "talk" : "sit", t: f.t });
    }
    f.r.rect(110, 26, 2, 26, C.wood);
    f.r.rect(103, 24, 16, 3, C.dark);
  }) as Paint,
  makeover: ((f) => {
    const k = loop(f.t, 12);
    sky(f.r, [200, 220, 240], [230, 240, 250]);
    f.r.rect(20, 10, 88, 50, [170, 160, 150]);
    f.r.rect(20, 10, Math.round(88 * k), 50, [250, 200, 150]);
    f.r.rect(54, 34, 16, 26, C.wood);
    f.r.rect(30, 22, 14, 10, [180, 220, 250]);
    f.r.rect(84, 22, 14, 10, [180, 220, 250]);
    f.r.rect(0, 60, f.r.w, 12, [120, 120, 120]);
    person(f.r, 18 + 88 * k - 4, 44, { shirt: C.orange, skin: SKIN[2], hair: HAIR[2], pose: "wave", t: f.t });
    const L = LOOKS.reality;
    f.r.rect(4, 64, 120, 4, L.ink);
    f.r.rect(4, 64, Math.round(120 * k), 4, L.accent);
  }) as Paint,
};

export const WEATHER_KINDS = ["sun", "cloud", "rain", "storm", "snow", "wind"] as const;

export type WeatherKind = (typeof WEATHER_KINDS)[number];

export function weatherIcon(f: Frame, x: number, y: number, kind: string): void {
  const r = f.r;
  if (kind === "sun") {
    r.disc(x + 4, y + 4, 3, C.yellow);
    for (let k = 0; k < 8; k++) if ((k + Math.floor(f.t * 2)) % 2 === 0) r.set(x + 4 + Math.round(Math.cos((k * Math.PI) / 4) * 5), y + 4 + Math.round(Math.sin((k * Math.PI) / 4) * 5), C.yellow);
    return;
  }
  const cl = kind === "storm" ? C.grey : WHITE;
  cloud(r, x, y + 1, 1.6, cl);
  if (kind === "rain") for (let k = 0; k < 3; k++) r.set(x + 2 + k * 2, y + 6 + (Math.floor(f.t * 6 + k) % 3), [120, 180, 250]);
  if (kind === "snow") for (let k = 0; k < 3; k++) r.set(x + 2 + k * 2, y + 6 + (Math.floor(f.t * 3 + k) % 3), WHITE);
  if (kind === "storm" && loop(f.t, 1.4) < 0.25) r.sprite(x + 3, y + 5, [".#", "#.", ".#"], { "#": C.yellow });
  if (kind === "wind") for (let k = 0; k < 2; k++) r.rect(x - 2 + ((f.t * 8 + k * 4) % 6), y + 6 + k * 2, 5, 1, WHITE, 0.8);
}

export type WeatherCell = { name: string; kind: string; temp: number };

export function parseWeather(lines: readonly string[]): WeatherCell[] {
  return lines
    .map((l) => l.split("|"))
    .filter((p) => p.length === 3 && Number.isFinite(Number(p[2])))
    .map(([name, kind, temp]) => ({ name, kind, temp: Number(temp) }));
}

const MAP = [
  "..........######.....................####.......",
  "........##########..........#############.......",
  ".......##########........################.......",
  ".........#######.........###############........",
  "..........####............##########............",
  "...........###.............########.............",
  "...........######...........#####...........##..",
  "............######..........####...........####.",
  ".............####...........###.............##..",
  "..............##.............#..................",
];

const weather = {
  map: ((f) => {
    const L = LOOKS.hava_durumu;
    sky(f.r, [20, 70, 140], [30, 90, 170]);
    const ox = 4;
    const oy = 12;
    MAP.forEach((row, j) => {
      for (let i = 0; i < row.length; i++) {
        const land = row[i] === "#";
        f.r.rect(ox + i * 2, oy + j * 4, 2, 4, land ? (j < 2 ? C.snow : j > 6 ? [190, 170, 100] : [80, 160, 80]) : [36, 110, 190]);
      }
    });
    for (let k = 0; k < 4; k++) {
      const x = ((k * 29 + f.t * (3 + k)) % 110) - 10;
      f.r.rect(x + ox, oy + 4 + k * 9, 14, 3, WHITE, 0.35);
      f.r.rect(x + ox + 3, oy + 3 + k * 9, 7, 1, WHITE, 0.35);
    }
    const cells = parseWeather(f.lines);
    const spots: [number, number][] = [
      [30, 14],
      [70, 18],
      [26, 34],
      [62, 36],
      [88, 42],
    ];
    cells.slice(0, spots.length).forEach((c, k) => {
      const [x, y] = spots[k];
      weatherIcon(f, x, y, c.kind);
      text(f.r, x + 10, y + 2, `${c.temp}°`, WHITE);
    });
    person(f.r, 108, 34, { shirt: L.main, skin: SKIN[1], hair: HAIR[1], pose: loop(f.t, 4) < 0.5 ? "wave" : "talk", t: f.t, scale: 2 });
  }) as Paint,
  week: ((f) => {
    const L = LOOKS.hava_durumu;
    sky(f.r, [40, 120, 210], [140, 200, 250]);
    for (let k = 0; k < 3; k++) cloud(f.r, ((k * 53 + f.t * (4 + k)) % 170) - 30, 4 + k * 22, 2, mix(WHITE, [140, 200, 250], 0.3));
    const cells = parseWeather(f.lines);
    const n = Math.max(1, Math.min(7, cells.length));
    const w = Math.floor((f.r.w - 8) / n);
    cells.slice(0, n).forEach((c, k) => {
      const x = 4 + k * w;
      card(f, x, 16, w - 2, 44, L);
      const name = fit(upper(c.name, f.lang), w - 4);
      text(f.r, x + Math.max(1, Math.floor((w - 2 - textWidth(name)) / 2)), 20, name, L.accent);
      weatherIcon(f, x + Math.floor((w - 2) / 2) - 4, 30, c.kind);
      const t = `${c.temp}°`;
      text(f.r, x + Math.floor((w - 2 - textWidth(t)) / 2), 48, t, WHITE);
    });
  }) as Paint,
};

export const PROGRAMS: Record<string, Paint> = {
  ana_haber: news(false),
  gun_ortasi: news(true),
  yildiz_kacagi: film.star,
  kayip_robot: film.robot,
  gece_treni: film.train,
  ada_evi: series.island,
  komsular: series.flats,
  okyanus_derinlikleri: doc.ocean,
  daglarin_sessizligi: doc.mountains,
  kuslarin_gocu: doc.birds,
  mac_gunu: sports.match,
  basket_gecesi: sports.basket,
  bisiklet_turu: sports.cycle,
  kup_kedi: cartoon.cat,
  zipzip_tavsan: cartoon.rabbit,
  canli_sahne: music.stage,
  ritim_listesi: music.chart,
  mutfakta_bir_gun: cooking.kitchen,
  pasta_atolyesi: cooking.cake,
  yol_hikayeleri: travel.road,
  liman_kentleri: travel.harbour,
  orman_sabahi: nature.forest,
  savan: nature.savanna,
  gezegenler: science.planets,
  atomun_icinde: science.atom,
  antik_kentler: history.cities,
  piramitlerin_sirri: history.pyramids,
  bil_bakalim: quiz.ask,
  buyuk_cark: quiz.wheel,
  gece_sohbeti: talk.night,
  sabah_kahvesi: talk.morning,
  kahkaha_sahnesi: comedy.stage,
  saskin_asci: comedy.chef,
  ada_yasami: reality.island,
  ev_yenileme: reality.makeover,
  gezegen_havasi: weather.map,
  haftalik_tahmin: weather.week,
};
