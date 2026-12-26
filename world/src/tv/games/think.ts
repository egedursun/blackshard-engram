import { hash, loop, mix, sky, wave } from "../kit";
import type { Rgb } from "../raster";
import { BLACK, LIGHT, bar, burst, clamp01, ease, frame, line, oval, panel, put, putRgb, segments, shadow, span, star, still, tri, vignette } from "./kit";
import type { Paint } from "./run";
import { GAME_TONES } from "./tones";

export const THINK = {
  rpg: { turn: 6, ground: 40 },
  strategy: { cell: 4, wave: 14, squad: 6 },
  simulation: { horizon: 21, bank: 0.2, speed: 0.9 },
  farming: { grow: 18, stages: 5, cols: 4, rows: 2 },
  city: { tile: 8, speed: 5, block: 4 },
  puzzle: { cols: 8, rows: 7, cell: 8, step: 1.6, level: 16 },
  card: { turn: 3.2, hand: 5 },
};

const wrap = (x: number, m: number) => ((x % m) + m) % m;

const WARRIOR = ["..hh..", ".hhhh.", ".ssss.", "aabbaa", "a.bb.a", "..bb..", ".l..l."];
const MAGE = ["...h..", "..hh..", ".hhhh.", ".ssss.", "abbbba", "abbbba", ".bbbb.", ".l..l."];
const HEALER = ["..hh..", ".hssh.", ".ssss.", "abbbba", "a.bb.a", ".bbbb.", ".l..l."];

export const rpg: Paint = (f) => {
  const T = GAME_TONES.rpg;
  const K = THINK.rpg;
  const { r, t } = f;
  const G = K.ground;
  sky(r, T.skyTop, T.skyLow, G);
  for (let k = 0; k < 5; k++) r.rect(0, G - 8 + k * 2, r.w, 1, mix(T.skyLow, T.groundLit, 0.2 + k * 0.1));
  for (let y = G; y < 54; y++) r.rect(0, y, r.w, 1, (y - G) % 4 === 0 ? T.groundLit : T.ground);
  for (let k = -6; k < 7; k++) line(r, 64 + k * 4, G, 64 + k * 22, 54, T.groundLit, 0.5);
  const cyc = Math.floor(t / K.turn);
  const k = t / K.turn - cyc;
  const who = cyc % 3;
  const hits = [0.18, 0.12, 0.15];
  const monsterHit = k > 0.3 && k < 0.42;
  const lunge = k > 0.58 && k < 0.7 ? Math.sin(span(k, 0.58, 0.7) * Math.PI) * 18 : 0;
  const mx = 16 + lunge + (monsterHit ? (Math.floor(t * 30) % 2) * 2 - 1 : 0);
  const my = G - 26 + Math.round(wave(t, 2.2));
  shadow(r, mx + 15, G + 4, 16, 3, 0.4);
  const body = monsterHit && Math.floor(t * 20) % 2 ? LIGHT : T.monster;
  const dark = monsterHit ? LIGHT : T.monsterDark;
  r.disc(mx + 15, my + 18, 12, body);
  r.disc(mx + 15, my + 21, 7, T.belly);
  r.disc(mx + 22, my + 7, 7, body);
  tri(r, mx + 2, my + 14, mx - 6, my + 2, mx + 6, my + 10, dark);
  tri(r, mx + 8, my + 6, mx + 2, my - 6, mx + 13, my + 2, dark);
  for (let q = 0; q < 3; q++) tri(r, mx + 10 + q * 5, my + 6, mx + 12 + q * 5, my, mx + 14 + q * 5, my + 6, dark);
  r.rect(mx + 23, my + 5, 3, 2, T.eye);
  r.rect(mx + 25, my + 10, 4, 1, BLACK);
  r.rect(mx + 6, my + 28, 5, 4, dark);
  r.rect(mx + 19, my + 28, 5, 4, dark);
  const party: [string[], Rgb][] = [
    [WARRIOR, T.warrior],
    [MAGE, T.mage],
    [HEALER, T.healer],
  ];
  const step = k > 0.12 && k < 0.42 ? Math.sin(span(k, 0.12, 0.42) * Math.PI) * 10 : 0;
  const struck = k > 0.64 && k < 0.74 ? (cyc + 1) % 3 : -1;
  party.forEach(([s, c], i) => {
    const px = 82 + i * 13 - (i === who ? step : 0) + (i === struck ? 3 : 0);
    const py = G - 10 + i * 4;
    shadow(r, px + 3, py + 15, 4, 1.2);
    const flash = i === struck && Math.floor(t * 20) % 2;
    r.sprite(px, py, s, { h: i === 1 ? T.mage : i === 0 ? T.steel : T.healer, s: T.skin, a: T.skin, b: flash ? LIGHT : c, l: BLACK }, false, 2);
    if (i === 0) line(r, px - 2, py + 6, px - 2, py - 4, T.steel);
    if (i === 1) line(r, px - 2, py + 2, px - 2, py + 14, T.fire);
    if (i === 2) r.rect(px - 3, py + 4, 2, 6, T.heal);
  });
  if (k > 0.26 && k < 0.36) {
    if (who === 0)
      for (let q = 0; q < 6; q++) line(r, mx + 28 - q, my + 4 + q * 3, mx + 8 + q, my + 20 + q * 2, LIGHT, 0.8 - q * 0.1);
    if (who === 1) {
      const fx = 80 - span(k, 0.26, 0.36) * 50;
      r.disc(fx, G - 6, 4, T.fire);
      r.disc(fx + 2, G - 7, 2, LIGHT);
    }
    if (who === 2) for (let q = 0; q < 5; q++) star(r, mx + 6 + q * 6, my + 6 + ((q * 7) % 15), 1, T.cursor);
  }
  burst(r, mx + 16, my + 14, span(k, 0.33, 0.6), cyc * 7, T.cursor, T.fire, 12, 16);
  if (k > 0.8 && k < 0.95) for (let q = 0; q < 8; q++) star(r, 84 + q * 4, G + 4 - span(k, 0.8, 0.95) * 18 - (q % 3) * 3, 1, T.heal, 1 - span(k, 0.8, 0.95));
  r.rect(0, 54, r.w, r.h - 54, BLACK);
  panel(r, 1, 54, 126, 17, T.window, T.edge, 0.95);
  const icons: Rgb[] = [T.steel, T.fire, T.heal];
  icons.forEach((c, i) => {
    const x = 10 + i * 12;
    r.rect(x, 58, 6, 6, mix(T.window, LIGHT, 0.15));
    if (i === 0) line(r, x + 1, 63, x + 5, 59, c);
    if (i === 1) r.disc(x + 3, 61, 2, c);
    if (i === 2) {
      r.rect(x + 2, 59, 2, 4, c);
      r.rect(x + 1, 60, 4, 2, c);
    }
  });
  const pick = k < 0.12 ? Math.floor(span(k, 0, 0.12) * 3) % 3 : who === 0 ? 0 : who === 1 ? 1 : 2;
  if (loop(t, 0.5) < 0.7) tri(r, 4 + pick * 12, 58, 4 + pick * 12, 64, 8 + pick * 12, 61, T.cursor);
  r.rect(46, 56, 1, 13, T.edge, 0.5);
  party.forEach(([, c], i) => {
    const y = 57 + i * 5;
    const loss = i === (cyc + 1) % 3 ? hits[i] * ease(span(k, 0.66, 0.74)) * (1 - ease(span(k, 0.82, 0.95))) : 0;
    const hp = 0.62 + 0.3 * hash(i * 13 + 1) - loss;
    r.rect(50, y, 4, 3, c);
    bar(r, 57, y, 40, 2, hp, hp < 0.4 ? T.low : T.hp, BLACK);
    bar(r, 101, y, 22, 2, 0.4 + 0.5 * hash(i + cyc * 3), T.mp, BLACK);
  });
  if (k < 0.04) r.rect(0, 0, r.w, 54, LIGHT, 0.1);
};

export const strategy: Paint = (f) => {
  const T = GAME_TONES.strategy;
  const K = THINK.strategy;
  const { r, t } = f;
  const C = K.cell;
  const height = (x: number, y: number) => Math.sin(x * 0.11 + 1.3) * Math.cos(y * 0.15 - 0.4) + Math.sin(x * 0.05 + y * 0.07) * 0.8 + Math.sin(x * 0.27 + y * 0.21) * 0.25;
  still(r, "strategy", (q) => {
    for (let j = 0; j < Math.ceil(q.h / C); j++)
      for (let i = 0; i < q.w / C; i++) {
        const h = height(i, j);
        let c: Rgb;
        const river = Math.abs(j - 9.5 - Math.sin(i * 0.22) * 3 - (i - 16) * 0.12) < 0.9 && Math.abs(i - 15.5) > 1;
        if (river || h < -0.95) c = T.water;
        else if (h < -0.6) c = T.sand;
        else if (h < 0.75) c = (i + j) % 2 ? T.grass : T.grassB;
        else if (h < 1.3) c = T.forest;
        else if (h < 1.6) c = T.hill;
        else c = T.snow;
        q.rect(i * C, j * C, C, C, c);
        if (h >= 0.75 && h < 1.3 && !river && hash(i * 31 + j * 17) > 0.4) {
          q.rect(i * C + 1, j * C, 2, 2, mix(T.forest, LIGHT, 0.15));
          q.rect(i * C + 1, j * C + 2, 1, 2, mix(T.forest, BLACK, 0.4));
        }
      }
  });
  for (let i = 0; i < r.w / C; i++)
    if (Math.floor(t * 2 + i * 3) % 7 === 0) {
      const j = Math.round(9.5 + Math.sin(i * 0.22) * 3 + (i - 16) * 0.12);
      if (Math.abs(i - 15.5) > 1) r.rect(i * C + 1, j * C + 1, 2, 1, LIGHT, 0.35);
    }
  const base = (x: number, y: number, c: Rgb) => {
    r.rect(x - 7, y - 5, 14, 10, mix(c, BLACK, 0.5), 0.5);
    for (const [dx, dy, w, h] of [
      [-6, -4, 6, 5],
      [1, -4, 5, 4],
      [-4, 2, 9, 3],
    ]) {
      r.rect(x + dx, y + dy, w, h, mix(c, LIGHT, 0.3));
      r.rect(x + dx, y + dy, w, 1, T.roof);
      r.rect(x + dx, y + dy + h, w, 1, BLACK, 0.4);
    }
    r.rect(x - 1, y - 9, 1, 5, LIGHT);
    r.rect(x, y - 9, 3, 2, c);
  };
  const blue: [number, number] = [18, 46];
  const red: [number, number] = [104, 20];
  base(blue[0], blue[1], T.blue);
  base(red[0], red[1], T.red);
  const w = Math.floor(t / K.wave);
  const k = t / K.wave - w;
  const meet: [number, number] = [62, 34];
  const units = (from: [number, number], c: Rgb, side: number) => {
    for (let u = 0; u < K.squad; u++) {
      const ox = ((u % 3) - 1) * 3;
      const oy = (Math.floor(u / 3) - 0.5) * 3;
      const go = ease(span(k, 0.05 + u * 0.01, 0.55));
      const x = from[0] + (meet[0] - side * 5 - from[0]) * go + ox;
      const y = from[1] + (meet[1] - from[1]) * go + oy;
      const fight = k > 0.55;
      const dead = fight && hash(w * 17 + u + side * 50) < span(k, 0.6, 0.95) * 0.8;
      if (dead) continue;
      const jig = fight ? Math.round(wave(t * 3 + u, 1)) : 0;
      r.rect(x + jig, y + 1, 2, 1, BLACK, 0.4);
      r.rect(x + jig, y - 1, 2, 2, c);
      r.set(x + jig, y - 1, mix(c, LIGHT, 0.5));
      if (fight && hash(Math.floor(t * 8) * 7 + u + side) > 0.7) r.set(x + side * 2 + jig, y - 1, T.gold);
    }
  };
  units(blue, T.blue, 1);
  units(red, T.red, -1);
  if (k > 0.55) for (let q = 0; q < 3; q++) burst(r, meet[0] + (hash(q + w) - 0.5) * 10, meet[1] + (hash(q * 3 + w) - 0.5) * 8, loop(t + q * 0.3, 0.9), Math.floor(t / 0.9) * 13 + q, T.gold, T.red, 6, 5);
  if (k < 0.12) {
    const g = ease(span(k, 0, 0.08));
    const x0 = blue[0] - 6;
    const y0 = blue[1] - 6;
    const bw = 14 * g + 2;
    const bh = 12 * g + 2;
    for (let q = 0; q < bw; q += 2) {
      r.set(x0 + q, y0, T.select);
      r.set(x0 + q, y0 + bh, T.select);
    }
    for (let q = 0; q < bh; q += 2) {
      r.set(x0, y0 + q, T.select);
      r.set(x0 + bw, y0 + q, T.select);
    }
  }
  if (k > 0.04 && k < 0.5) {
    const p = loop(t, 0.6);
    frame(r, meet[0] - 5 - p * 3, meet[1] - 3 - p * 2, 6 + p * 6, 6 + p * 4, T.select, 1 - p);
  }
  for (let j = 0; j < 22; j++)
    for (let i = 0; i < 30; i++) {
      const x = 90 + i;
      const y = 50 + j;
      if ((x - 128) ** 2 / 900 + (y - 72) ** 2 / 500 < 1) r.set(x, y, T.fog, ((x + y) % 2 ? 0.75 : 0.6) * clamp01(1.4 - ((x - 128) ** 2 / 900 + (y - 72) ** 2 / 500)));
    }
  r.rect(0, 0, r.w, 7, T.ui, 0.88);
  r.rect(0, 7, r.w, 1, mix(T.ui, LIGHT, 0.3));
  r.rect(3, 2, 3, 3, T.gold);
  bar(r, 8, 3, 22, 1, 0.35 + 0.5 * loop(t, 30), T.gold, BLACK);
  r.rect(36, 2, 3, 3, T.wood);
  bar(r, 41, 3, 22, 1, 0.6 + 0.3 * wave(t, 20), T.wood, BLACK);
  segments(r, 92, 2, 8, 3 + (w % 4), T.blue, mix(T.ui, T.blue, 0.3), 3, 3, 1);
  panel(r, 101, 52, 25, 18, T.ui, mix(T.ui, LIGHT, 0.4), 0.92);
  for (let j = 0; j < 16; j++)
    for (let i = 0; i < 23; i++) {
      const h = height(i * 1.4, j * 1.2);
      r.set(102 + i, 53 + j, h < -0.95 ? T.water : h < 0.75 ? T.grass : h < 1.3 ? T.forest : T.hill);
    }
  r.rect(102 + blue[0] / 5.6, 53 + blue[1] / 4.8, 2, 2, T.blue);
  r.rect(102 + red[0] / 5.6, 53 + red[1] / 4.8, 2, 2, T.red);
  frame(r, 108, 56, 9, 7, LIGHT, 0.8);
};

export const simulation: Paint = (f) => {
  const T = GAME_TONES.simulation;
  const K = THINK.simulation;
  const { r, t } = f;
  const bank = Math.sin(t * 0.37) * K.bank + Math.sin(t * 0.91) * 0.05;
  const pitch = Math.sin(t * 0.23) * 3;
  const cx = 64;
  const cy = K.horizon;
  const ca = Math.cos(bank);
  const sa = Math.sin(bank);
  const fly = t * K.speed * 10;
  const drift = t * 3;
  const [sr, sg, sb] = T.skyLow;
  const [ur, ug, ub] = T.skyTop;
  const [hr, hg, hb] = T.haze;
  for (let y = 0; y < 50; y++)
    for (let x = 0; x < r.w; x++) {
      const dx = x - cx;
      const dy = y - cy;
      const u = dx * ca + dy * sa;
      const v = -dx * sa + dy * ca - pitch;
      if (v < 0) {
        const k = clamp01(-v / 30);
        putRgb(r, x, y, sr + (ur - sr) * k, sg + (ug - sg) * k, sb + (ub - sb) * k);
        continue;
      }
      const z = 30 / (v + 0.5);
      const gx = u * z * 0.2 + drift;
      const gz = z + fly;
      const cell = hash(Math.floor(gx / 7) * 7919 + Math.floor(gz / 6) * 104729);
      let c = T.fields[Math.floor(cell * T.fields.length)];
      if (Math.abs(gx - 30 - Math.sin(gz * 0.05) * 30) < 2.5) c = T.river;
      const seam = wrap(gx, 7) < 0.35 || wrap(gz, 6) < 0.3 ? 0.82 : 1;
      const k = clamp01(1 - v / 9) * 0.8;
      putRgb(r, x, y, c[0] * seam + (hr - c[0] * seam) * k, c[1] * seam + (hg - c[1] * seam) * k, c[2] * seam + (hb - c[2] * seam) * k);
    }
  for (let k = 0; k < 4; k++) {
    const depth = wrap(k * 0.25 + t * 0.06, 1);
    const sx = cx + (hash(k * 9) - 0.5) * 140 * (0.3 + depth);
    const sy = cy - 8 - (1 - depth) * 6 + (sx - cx) * sa;
    const s = 2 + depth * 9;
    oval(r, sx, sy, s * 1.8, s * 0.5, T.cloud, 0.85);
    oval(r, sx + s * 0.6, sy - s * 0.3, s, s * 0.45, T.cloud, 0.85);
  }
  tri(r, 0, 0, 14, 0, 0, 50, T.frame);
  tri(r, 127, 0, 113, 0, 127, 50, T.frame);
  r.rect(0, 0, r.w, 3, T.frame);
  r.rect(62, 0, 4, 4, T.frame);
  for (let y = 44; y < r.h; y++) r.rect(0, y, r.w, 1, y < 47 ? T.dashLit : T.dash);
  const dial = (x: number, y: number, rad: number, a: number) => {
    r.disc(x, y, rad + 1, T.frame);
    r.disc(x, y, rad, T.dial);
    for (let q = 0; q < 8; q++) r.set(x + Math.cos((q / 8) * Math.PI * 2) * (rad - 1), y + Math.sin((q / 8) * Math.PI * 2) * (rad - 1), T.needle, 0.6);
    line(r, x, y, x + Math.cos(a) * (rad - 1.5), y + Math.sin(a) * (rad - 1.5), T.mark);
  };
  const ax = 38;
  const ay = 58;
  const ar = 9;
  r.disc(ax, ay, ar + 1, T.frame);
  for (let y = -ar; y <= ar; y++)
    for (let x = -ar; x <= ar; x++) {
      if (x * x + y * y > ar * ar) continue;
      const v = -x * sa + y * ca - pitch * 0.6;
      r.set(ax + x, ay + y, v < 0 ? T.attSky : T.attGround);
    }
  line(r, ax - 5, ay, ax - 2, ay, T.mark);
  line(r, ax + 2, ay, ax + 5, ay, T.mark);
  r.set(ax, ay, T.mark);
  dial(16, 58, 7, -Math.PI / 2 + loop(t, 40) * Math.PI * 2);
  dial(90, 58, 7, -Math.PI * 0.8 + 0.4 * wave(t, 9));
  dial(112, 58, 7, Math.PI * 0.2 + bank * 3);
  panel(r, 52, 49, 26, 18, T.screen, T.frame, 1);
  for (let q = 0; q < 6; q++) r.rect(54, 52 + q * 2.5, 22, 1, mix(T.screen, T.screenLit, 0.2));
  line(r, 56, 64, 74, 52, T.screenLit, 0.8);
  r.rect(64 + Math.sin(t * 0.4) * 6, 57, 2, 2, T.mark);
  const yx = 64;
  const yy = 70;
  const yaw = (x: number, y: number): [number, number] => [yx + (x * ca - y * sa), yy + (x * sa + y * ca)];
  const [lx, ly] = yaw(-12, -6);
  const [rx, ry] = yaw(12, -6);
  const [lb, lby] = yaw(-12, 0);
  const [rb, rby] = yaw(12, 0);
  for (let w = 0; w < 2; w++) {
    line(r, lx, ly + w, lb, lby + w, T.yoke);
    line(r, rx, ry + w, rb, rby + w, T.yoke);
    line(r, lb, lby + w, rb, rby + w, T.yoke);
  }
  line(r, lx, ly, lb, lby, T.yokeLit);
  line(r, rx, ry, rb, rby, T.yokeLit);
  r.rect(yx - 2, yy - 1, 4, 3, T.yoke);
};

const CROP = ["pumpkin", "tomato", "wheat", "carrot"] as const;

export const farming: Paint = (f) => {
  const T = GAME_TONES.farming;
  const K = THINK.farming;
  const { r, t } = f;
  still(r, "farming", (q) => {
    for (let y = 0; y < q.h; y++)
      for (let x = 0; x < q.w; x++) {
        const n = hash(Math.floor(x / 3) * 131 + Math.floor(y / 3) * 977);
        put(q, x, y, n > 0.93 ? T.tuft : (Math.floor(x / 8) + Math.floor(y / 8)) % 2 ? T.grass : T.grassB);
      }
  });
  r.rect(0, 0, r.w, 15, mix(T.grass, T.tuft, 0.3));
  r.rect(4, 1, 26, 13, T.barn);
  tri(r, 2, 4, 17, -4, 32, 4, T.roof);
  r.rect(13, 7, 8, 7, T.barnDark);
  line(r, 13, 7, 21, 14, T.fence);
  line(r, 21, 7, 13, 14, T.fence);
  for (let x = 34; x < r.w; x += 6) {
    r.rect(x, 7, 2, 7, T.fence);
    r.rect(x, 13, 2, 1, T.fenceDark);
  }
  r.rect(34, 9, r.w - 34, 1, T.fence);
  r.rect(34, 12, r.w - 34, 1, T.fenceDark);
  r.rect(0, 15, r.w, 1, mix(T.tuft, BLACK, 0.2));
  r.rect(0, 38, r.w, 5, T.path);
  r.rect(0, 38, r.w, 1, mix(T.path, BLACK, 0.12));
  const pw = 24;
  const ph = 15;
  for (let j = 0; j < K.rows; j++)
    for (let i = 0; i < K.cols; i++) {
      const x = 10 + i * (pw + 6);
      const y = j ? 45 : 20;
      const crop = CROP[(i + j * 3) % CROP.length];
      const g = loop(t + i * 3.1 + j * 7.7, K.grow);
      const stage = Math.min(K.stages - 1, Math.floor(g * (K.stages + 1)));
      const wet = g < 0.45;
      r.rect(x, y, pw, ph, wet ? T.soilWet : T.soil);
      for (let q = 0; q < ph; q += 3) r.rect(x, y + q + 2, pw, 1, T.soilDark);
      frame(r, x - 1, y - 1, pw + 2, ph + 2, mix(T.soilDark, BLACK, 0.2));
      for (let a = 0; a < 4; a++)
        for (let b = 0; b < 3; b++) {
          const px = x + 3 + a * 6;
          const py = y + 4 + b * 4;
          if (stage === 1) r.rect(px, py, 1, 1, T.soilDark);
          if (stage === 2) {
            r.set(px, py - 1, T.sprout);
            r.set(px + 1, py - 2, T.sprout);
          }
          if (stage >= 3) {
            const c = crop === "wheat" ? mix(T.leaf, T.wheat, stage === 4 ? 0.9 : 0.3) : T.leaf;
            r.rect(px - 1, py - 2, 3, 2, c);
            r.set(px, py - 3, c);
          }
          if (stage === 4) {
            if (crop === "pumpkin") {
              r.rect(px - 1, py - 1, 4, 2, T.pumpkin);
              r.set(px, py - 1, mix(T.pumpkin, LIGHT, 0.4));
            }
            if (crop === "tomato") {
              r.set(px - 1, py - 1, T.tomato);
              r.set(px + 1, py, T.tomato);
            }
            if (crop === "wheat") r.rect(px, py - 4, 1, 2, T.wheat);
            if (crop === "carrot") r.rect(px, py - 1, 1, 2, T.carrot);
          }
        }
      if (g > 0.94) for (let q = 0; q < 4; q++) star(r, x + 4 + q * 5, y + 3 - span(g, 0.94, 1) * 8, 1, LIGHT, 1 - span(g, 0.94, 1));
    }
  const route = loop(t, 16);
  const fx = route < 0.5 ? 6 + route * 2 * 112 : 118 - (route - 0.5) * 2 * 112;
  const fy = 36;
  const face = route < 0.5;
  const step = Math.floor(t * 6) % 2;
  shadow(r, fx + 3, fy + 7, 3.5, 1);
  r.rect(fx, fy - 1, 7, 1, T.hat);
  r.rect(fx + 1, fy - 2, 5, 1, T.hat);
  r.rect(fx + 2, fy, 3, 2, T.skin);
  r.rect(fx + 1, fy + 2, 5, 3, T.farmer);
  r.rect(fx + 2, fy + 5, 1, 2 - step, T.soilDark);
  r.rect(fx + 4, fy + 5, 1, 1 + step, T.soilDark);
  const can = face ? fx + 7 : fx - 3;
  r.rect(can, fy + 2, 3, 3, T.water);
  r.rect(face ? can + 3 : can - 1, fy + 2, 1, 1, T.water);
  for (let q = 0; q < 3; q++) {
    const d = loop(t * 2 + q / 3, 1);
    r.set((face ? can + 4 : can - 2) + (face ? d * 3 : -d * 3), fy + 3 + d * 6, T.water, 1 - d);
  }
  for (let c = 0; c < 3; c++) {
    const cxk = loop(t * 0.05 + c * 0.31, 1);
    const cx = 40 + Math.sin(cxk * Math.PI * 2) * 40 + c * 12;
    const cy = 64 + Math.cos(cxk * Math.PI * 4 + c) * 3;
    const peck = loop(t + c * 0.7, 1.4) < 0.2 ? 1 : 0;
    r.rect(cx, cy, 4, 3, T.chicken);
    r.rect(cx + 3, cy - 2 + peck, 2, 2, T.chicken);
    r.set(cx + 4, cy - 3 + peck, T.comb);
    r.set(cx + 5, cy - 1 + peck, T.hat);
  }
  panel(r, 96, 1, 30, 9, T.ui, T.uiEdge, 0.85);
  const day = loop(t, 60);
  for (let q = 0; q < 9; q++) r.set(99 + q * 1.4, 7 - Math.sin((q / 8) * Math.PI) * 4, T.uiEdge, 0.5);
  r.disc(99 + day * 11, 7 - Math.sin(day * Math.PI) * 4, 1.6, T.sun);
  r.rect(113, 4, 3, 3, T.coin);
  segments(r, 117, 4, 4, 1 + (Math.floor(t / 6) % 4), T.coin, mix(T.ui, T.coin, 0.3), 1, 3, 1);
  panel(r, 44, 61, 40, 10, T.ui, T.uiEdge, 0.88);
  const tools: Rgb[] = [T.wheat, T.water, T.fence, T.leaf];
  tools.forEach((c, i) => {
    const x = 47 + i * 9;
    r.rect(x, 63, 7, 6, mix(T.ui, LIGHT, 0.12));
    r.rect(x + 2, 64, 3, 4, c);
    if (i === 1) frame(r, x - 1, 62, 9, 8, LIGHT);
  });
};

export const city_building: Paint = (f) => {
  const T = GAME_TONES.city;
  const K = THINK.city;
  const { r, t } = f;
  const S = K.tile;
  const B = K.block;
  const front = t * K.speed;
  const camX = front - 86;
  const camY = Math.sin(t * 0.05) * 20 + 10;
  const zone = (bi: number, bj: number) => Math.floor(hash(bi * 977 + bj * 131) * 3);
  const age = (wx: number, wy: number) => front + Math.sin(wy * 0.08) * 6 - wx;
  for (let y = 0; y < r.h; y++)
    for (let x = 0; x < r.w; x++) {
      const wx = x + camX;
      const wy = y + camY;
      const ti = Math.floor(wx / S);
      const tj = Math.floor(wy / S);
      const road = wrap(ti, B) === 0 || wrap(tj, B) === 0;
      let c: Rgb = (ti + tj) % 2 ? T.grass : T.grassB;
      if (road && age(wx, wy) > -S * 2) {
        const lx = wrap(wx, S);
        const ly = wrap(wy, S);
        c = T.road;
        if (wrap(ti, B) === 0 && wrap(tj, B) !== 0 && (lx < 1 || lx >= S - 1)) c = T.curb;
        if (wrap(tj, B) === 0 && wrap(ti, B) !== 0 && (ly < 1 || ly >= S - 1)) c = T.curb;
        if (wrap(ti, B) === 0 && wrap(tj, B) !== 0 && Math.abs(lx - S / 2 + 0.5) < 0.6 && wrap(wy, 4) < 2) c = T.roadLine;
        if (wrap(tj, B) === 0 && wrap(ti, B) !== 0 && Math.abs(ly - S / 2 + 0.5) < 0.6 && wrap(wx, 4) < 2) c = T.roadLine;
      }
      put(r, x, y, c);
    }
  const i0 = Math.floor(camX / S) - 1;
  const j0 = Math.floor(camY / S) - 1;
  for (let tj = j0; tj < j0 + r.h / S + 3; tj++)
    for (let ti = i0; ti < i0 + r.w / S + 3; ti++) {
      if (wrap(ti, B) === 0 || wrap(tj, B) === 0) continue;
      const x = ti * S - camX;
      const y = tj * S - camY;
      const z = zone(Math.floor(ti / B), Math.floor(tj / B));
      const a = age(ti * S + S / 2, tj * S + S / 2);
      const zc = [T.zoneR, T.zoneC, T.zoneI][z];
      const h = hash(ti * 7919 + tj * 104729);
      if (a < -S * 1.2) {
        if (a > -S * 5)
          for (let q = 0; q < S; q += 2) {
            r.set(x + q, y, zc, 0.6);
            r.set(x, y + q, zc, 0.6);
          }
        continue;
      }
      if (a < S * 1.5) {
        const k = clamp01((a + S * 1.2) / (S * 2.7));
        const hh = Math.round(k * 5);
        r.rect(x + 1, y + 1, S - 2, S - 2, mix(T.road, zc, 0.3));
        r.rect(x + 1, y + S - 1 - hh, S - 2, hh, mix(zc, T.house, 0.4));
        frame(r, x + 1, y + S - 2 - hh, S - 2, hh + 1, T.scaffold);
        if (h > 0.6) {
          line(r, x + S - 2, y + S - 1, x + S - 2, y - 6, T.scaffold);
          line(r, x + S - 2, y - 6, x - 3, y - 6, T.scaffold);
          r.rect(x - 3 + loop(t + h * 5, 3) * 6, y - 5, 1, 3, T.scaffold);
        }
        continue;
      }
      r.rect(x + 2, y + 2, S - 2, S - 2, BLACK, 0.3);
      if (z === 0) {
        if (h > 0.75) {
          r.disc(x + S / 2, y + S / 2, 3, T.tree);
          r.disc(x + S / 2 - 1, y + S / 2 - 1, 1.5, mix(T.tree, LIGHT, 0.3));
        } else {
          const roof = T.roofs[Math.floor(h * T.roofs.length)];
          r.rect(x + 1, y + 2, S - 2, S - 3, T.house);
          r.rect(x + 1, y + 1, S - 2, 3, roof);
          r.rect(x + 1, y + 1, S - 2, 1, mix(roof, LIGHT, 0.35));
          r.set(x + 3, y + 5, mix(T.house, BLACK, 0.4));
        }
      } else if (z === 1) {
        const lift = 2 + Math.floor(h * 4);
        r.rect(x + 3, y + 3, S - 2, S - 2, BLACK, 0.25);
        r.rect(x + 1, y + 1 - lift, S - 2, S - 2 + lift, T.officeDark);
        r.rect(x + 1, y + 1 - lift, S - 2, 3, T.office);
        for (let q = 0; q < S - 2 + lift - 3; q += 2) r.rect(x + 2, y + 4 - lift + q, S - 4, 1, hash(ti + tj * 3 + q) > 0.5 ? T.officeLit : T.office);
      } else {
        r.rect(x + 1, y + 2, S - 2, S - 3, T.factory);
        for (let q = 0; q < S - 2; q += 3) r.rect(x + 1 + q, y + 2, 2, 1, T.factoryDark);
        r.rect(x + S - 3, y - 2, 2, 4, T.factoryDark);
        for (let q = 0; q < 4; q++) {
          const p = loop(t * 0.5 + q * 0.25 + h, 1);
          r.disc(x + S - 2 + p * 3, y - 3 - p * 8, 1 + p * 1.5, T.smoke, 0.6 * (1 - p));
        }
      }
    }
  for (let c = 0; c < 14; c++) {
    const horiz = c % 2 === 0;
    const lane = Math.floor(hash(c * 7) * 9) * B;
    const pos = wrap(hash(c * 3) * 400 + t * (12 + hash(c) * 10), 400) + camX - 100;
    const wx = horiz ? pos : lane * S + 2;
    const wy = horiz ? lane * S + 2 + Math.floor(camY / (S * B)) * S * B : pos - camX + camY;
    if (age(wx, wy) < S * 2) continue;
    const col = T.cars[c % T.cars.length];
    r.rect(wx - camX, wy - camY, horiz ? 3 : 2, horiz ? 2 : 3, col);
  }
  const gx = Math.floor((front - 4) / S) * S - camX;
  const gy = Math.floor((camY + 30) / S) * S - camY + S;
  frame(r, gx, gy, S * 2, S * 2, T.ghost, 0.5 + 0.5 * wave(t, 1));
  r.rect(gx + 1, gy + 1, S * 2 - 2, S * 2 - 2, T.ghost, 0.2);
  r.rect(0, 0, r.w, 8, T.ui, 0.88);
  const meters: [Rgb, number][] = [
    [T.pop, 0.3 + 0.6 * loop(t, 90)],
    [T.money, 0.5 + 0.3 * wave(t, 17)],
    [T.power, 0.7 + 0.2 * wave(t, 11)],
  ];
  meters.forEach(([c, k], i) => {
    r.rect(3 + i * 40, 2, 4, 4, c);
    bar(r, 9 + i * 40, 3, 26, 2, k, c, BLACK);
  });
};

type Board = { gems: number[]; from: number[]; swap: [number, number] | null; gone: number[] };

function settle(b: number[], cols: number, rows: number, seed: number, idx: number): { gems: number[]; from: number[] } {
  const out = new Array<number>(cols * rows).fill(-1);
  const from = new Array<number>(cols * rows).fill(0);
  for (let i = 0; i < cols; i++) {
    let w = rows - 1;
    for (let j = rows - 1; j >= 0; j--)
      if (b[j * cols + i] >= 0) {
        out[w * cols + i] = b[j * cols + i];
        from[w * cols + i] = j;
        w--;
      }
    let spawn = -1;
    for (; w >= 0; w--) {
      let g = Math.floor(hash(seed + idx * 131 + i * 17 + w * 7) * 6);
      if (w + 2 < rows && out[(w + 1) * cols + i] === g && out[(w + 2) * cols + i] === g) g = (g + 1) % 6;
      out[w * cols + i] = g;
      from[w * cols + i] = spawn--;
    }
  }
  return { gems: out, from };
}

function runs(b: number[], cols: number, rows: number): number[] {
  const hit = new Set<number>();
  for (let j = 0; j < rows; j++)
    for (let i = 0; i + 2 < cols; i++) {
      const g = b[j * cols + i];
      if (g >= 0 && b[j * cols + i + 1] === g && b[j * cols + i + 2] === g) [0, 1, 2].forEach((d) => hit.add(j * cols + i + d));
    }
  for (let i = 0; i < cols; i++)
    for (let j = 0; j + 2 < rows; j++) {
      const g = b[j * cols + i];
      if (g >= 0 && b[(j + 1) * cols + i] === g && b[(j + 2) * cols + i] === g) [0, 1, 2].forEach((d) => hit.add((j + d) * cols + i));
    }
  return [...hit];
}

function board(level: number, step: number): Board {
  const { cols, rows } = THINK.puzzle;
  let gems = settle(new Array<number>(cols * rows).fill(-1), cols, rows, level * 7919, 0).gems;
  let from = new Array<number>(cols * rows).fill(0).map((_, k) => Math.floor(k / cols));
  for (let s = 0; s <= step; s++) {
    const n = cols * rows;
    const start = Math.floor(hash(level * 31 + s * 7) * n);
    let pick: [number, number] | null = null;
    for (let q = 0; q < n && !pick; q++) {
      const a = (start + q) % n;
      for (const d of [1, cols]) {
        const b = a + d;
        if (b >= n || (d === 1 && b % cols === 0)) continue;
        const test = gems.slice();
        [test[a], test[b]] = [test[b], test[a]];
        if (runs(test, cols, rows).length) {
          pick = [a, b];
          break;
        }
      }
    }
    if (!pick) return { gems, from, swap: null, gone: [] };
    const swapped = gems.slice();
    [swapped[pick[0]], swapped[pick[1]]] = [swapped[pick[1]], swapped[pick[0]]];
    const gone = runs(swapped, cols, rows);
    if (s === step) return { gems: swapped, from, swap: pick, gone };
    gone.forEach((k) => (swapped[k] = -1));
    const next = settle(swapped, cols, rows, level * 7919, s + 1);
    gems = next.gems;
    from = next.from;
  }
  return { gems, from, swap: null, gone: [] };
}

function gem(r: Parameters<Paint>[0]["r"], x: number, y: number, g: number, s: number, flash: number): void {
  const T = GAME_TONES.puzzle;
  const c = mix(T.gems[g], LIGHT, flash);
  const d = mix(c, BLACK, 0.35);
  const cx = x + 3.5;
  const cy = y + 3.5;
  const h = 3 * s;
  if (g === 0) {
    r.rect(cx - h, cy - h, h * 2, h * 2, d);
    r.rect(cx - h + 1, cy - h + 1, h * 2 - 2, h * 2 - 2, c);
  } else if (g === 1) {
    r.disc(cx, cy, h + 0.3, d);
    r.disc(cx, cy, h - 0.6, c);
  } else if (g === 2) {
    tri(r, cx, cy - h - 0.5, cx - h - 0.5, cy, cx + h + 0.5, cy, c);
    tri(r, cx, cy + h + 0.5, cx - h - 0.5, cy, cx + h + 0.5, cy, d);
  } else if (g === 3) {
    r.rect(cx - h + 1, cy - h, h * 2 - 2, h * 2, d);
    r.rect(cx - h, cy - h + 1, h * 2, h * 2 - 2, d);
    r.rect(cx - h + 1, cy - h + 1, h * 2 - 2, h * 2 - 2, c);
  } else if (g === 4) {
    tri(r, cx, cy + h + 0.5, cx - h - 0.5, cy - h + 0.5, cx + h + 0.5, cy - h + 0.5, c);
    r.rect(cx - h, cy - h, h * 2, 1, d);
  } else {
    tri(r, cx, cy - h - 0.5, cx - h, cy + h, cx + h, cy + h, c);
    tri(r, cx, cy + h + 0.5, cx - h, cy - h * 0.5, cx + h, cy - h * 0.5, c);
  }
  if (s > 0.6) r.rect(cx - 1.5, cy - 1.5, 1, 1, LIGHT);
}

export const puzzle: Paint = (f) => {
  const T = GAME_TONES.puzzle;
  const K = THINK.puzzle;
  const { r, t } = f;
  sky(r, T.backTop, T.backLow);
  for (let q = 0; q < 10; q++) {
    const x = wrap(hash(q) * 140 + Math.sin(t * 0.2 + q) * 10, 140) - 6;
    const y = wrap(hash(q + 5) * 80 - t * (2 + hash(q + 2) * 3), 80) - 4;
    r.disc(x, y, 2 + hash(q + 9) * 4, T.bokeh, 0.08 + hash(q + 3) * 0.08);
  }
  const C = K.cell;
  const ox = 32;
  const oy = 9;
  panel(r, ox - 3, oy - 3, K.cols * C + 6, K.rows * C + 6, T.board, T.gold, 0.92);
  frame(r, ox - 2, oy - 2, K.cols * C + 4, K.rows * C + 4, T.goldDark);
  for (let j = 0; j < K.rows; j++) for (let i = 0; i < K.cols; i++) r.rect(ox + i * C, oy + j * C, C, C, (i + j) % 2 ? T.cellA : T.cellB);
  const n = Math.floor(t / K.step);
  const level = Math.floor(n / K.level);
  const s = n % K.level;
  const k = t / K.step - n;
  const b = board(level, s);
  const clear = !b.swap || s === K.level - 1;
  const fall = ease(span(k, 0.62, 0.92));
  const pop = span(k, 0.38, 0.62);
  for (let j = 0; j < K.rows; j++)
    for (let i = 0; i < K.cols; i++) {
      const idx = j * K.cols + i;
      const g = b.gems[idx];
      if (g < 0) continue;
      let x = ox + i * C;
      let y = oy + j * C;
      let scale = 1;
      let flash = 0;
      if (clear) {
        const d = span(k, 0.2 + ((i + j) % 6) * 0.05, 0.9);
        y += d * d * 70;
        flash = span(k, 0, 0.3) * (1 - d);
      } else {
        const sw = ease(span(k, 0.18, 0.38));
        if (b.swap && (idx === b.swap[0] || idx === b.swap[1])) {
          const other = idx === b.swap[0] ? b.swap[1] : b.swap[0];
          x += ((other % K.cols) - i) * C * (1 - sw);
          y += (Math.floor(other / K.cols) - j) * C * (1 - sw);
        }
        if (b.gone.includes(idx)) {
          flash = pop > 0 ? 0.7 : 0;
          scale = 1 - ease(pop);
          if (scale <= 0.05) continue;
        }
      }
      if (y > oy + K.rows * C) continue;
      gem(r, x, y, g, scale, flash);
    }
  if (!clear) {
    if (k > 0.62 || k < 0.05) {
      const next = board(level, s + 1);
      if (k > 0.62) {
        for (let j = 0; j < K.rows; j++) for (let i = 0; i < K.cols; i++) r.rect(ox + i * C, oy + j * C, C, C, (i + j) % 2 ? T.cellA : T.cellB);
        for (let j = 0; j < K.rows; j++)
          for (let i = 0; i < K.cols; i++) {
            const idx = j * K.cols + i;
            const from = next.from[idx];
            const y = oy + (from + (j - from) * fall) * C;
            if (y < oy - C + 1) continue;
            gem(r, ox + i * C, Math.max(oy - 2, y), next.gems[idx], 1, 0);
          }
        r.rect(ox - 2, oy - 10, K.cols * C + 4, 8, T.backTop);
        frame(r, ox - 3, oy - 3, K.cols * C + 6, K.rows * C + 6, T.gold);
      }
    }
    if (b.swap && k < 0.4) {
      const a = b.swap[0];
      frame(r, ox + (a % K.cols) * C, oy + Math.floor(a / K.cols) * C, C, C, T.cursor, 0.6 + 0.4 * wave(t, 0.4));
    }
    if (pop > 0 && pop < 1) for (const idx of b.gone) star(r, ox + (idx % K.cols) * C + 3.5, oy + Math.floor(idx / K.cols) * C + 3.5, pop < 0.5 ? 2 : 1, LIGHT, 1 - pop);
  } else if (k > 0.85) r.rect(0, 0, r.w, r.h, LIGHT, span(k, 0.85, 1) * 0.5);
  panel(r, 4, 9, 20, 56, T.board, T.gold, 0.85);
  segments(r, 8, 59, 12, Math.round(((s + k) / K.level) * 12), T.score, mix(T.board, T.score, 0.25), 12, 3, 1, true);
  panel(r, 104, 9, 20, 22, T.board, T.gold, 0.85);
  gem(r, 110, 13, level % 6, 1, 0);
  segments(r, 108, 25, 4, 4 - (s % 5), T.score, mix(T.board, T.score, 0.25), 2, 2, 1);
  panel(r, 104, 35, 20, 30, T.board, T.gold, 0.85);
  for (let q = 0; q < 3; q++) r.disc(114, 42 + q * 8, 2.5, q < 3 - (level % 3) ? T.score : mix(T.board, T.score, 0.25));
  vignette(r, 0.9, T.backTop);
};

const SUITS = {
  heart: [".#.#.", "#####", "#####", ".###.", "..#.."],
  diamond: ["..#..", ".###.", "#####", ".###.", "..#.."],
  club: ["..#..", ".###.", "##.##", "#####", "..#.."],
  spade: ["..#..", ".###.", "#####", "#####", ".#.#."],
};
const SUIT_LIST = ["heart", "diamond", "club", "spade"] as const;

function playing(r: Parameters<Paint>[0]["r"], x: number, y: number, id: number, w = 13, h = 18, face = true): void {
  const T = GAME_TONES.card;
  x = Math.round(x);
  y = Math.round(y);
  r.rect(x + 1, y + 1, w, h, BLACK, 0.35);
  r.rect(x, y, w, h, face ? T.face : T.back);
  frame(r, x, y, w, h, face ? T.edge : T.backLit);
  if (!face) {
    for (let j = 2; j < h - 2; j += 2) for (let i = 2 + (j % 4 ? 1 : 0); i < w - 2; i += 2) r.set(x + i, y + j, T.backLit);
    return;
  }
  const suit = SUIT_LIST[id % 4];
  const c = suit === "heart" || suit === "diamond" ? T.red : T.black;
  if (w < 9) return;
  const rank = 1 + (Math.floor(id / 4) % 3);
  const spots: [number, number][][] = [
    [[4, 6.5]],
    [
      [4, 2],
      [4, 11],
    ],
    [
      [1.5, 1.5],
      [4, 6.5],
      [6.5, 11.5],
    ],
  ];
  for (const [sx, sy] of spots[rank - 1]) r.sprite(x + Math.round(sx), y + Math.round(sy), SUITS[suit], { "#": c });
}

export const card: Paint = (f) => {
  const T = GAME_TONES.card;
  const K = THINK.card;
  const { r, t } = f;
  for (let y = 0; y < r.h; y++) {
    const d = Math.abs(y - 36) / 36;
    r.rect(0, y, r.w, 1, mix(T.felt, T.feltDark, d * 0.7));
  }
  for (let q = 0; q < 140; q++) r.set(hash(q) * 128, hash(q + 300) * 72, T.feltDark, 0.5);
  oval(r, 64, 36, 30, 14, mix(T.felt, LIGHT, 0.06));
  r.rect(0, 0, r.w, 3, T.rim);
  r.rect(0, 3, r.w, 1, T.rimLit);
  const n = Math.floor(t / K.turn);
  const k = t / K.turn - n;
  const slotOf = (m: number) => Math.floor(hash(m * 17 + 5) * K.hand);
  const counts = new Array<number>(K.hand).fill(0);
  for (let m = 0; m < n; m++) counts[slotOf(m)]++;
  const hand = counts.map((c, i) => Math.floor(hash(i * 977 + c * 131) * 24));
  const play = slotOf(n);
  const theirs = (m: number) => Math.floor(hash(m * 41 + 3) * 24);
  const lift = ease(span(k, 0, 0.15));
  const travel = ease(span(k, 0.18, 0.42));
  const flip = span(k, 0.55, 0.78);
  const draw = ease(span(k, 0.82, 1));
  for (let q = 0; q < 5; q++) playing(r, 10 - q * 0.5, 24 - q * 0.5, 0, 13, 18, false);
  for (let q = 0; q < 3; q++)
    for (let c = 0; c < 6 - q * 2; c++) {
      const col = T.chips[q % T.chips.length];
      const cx = 100 + q * 10;
      const cy = 46 - c * 2;
      oval(r, cx + 1, cy + 2, 4.5, 2, BLACK, 0.25);
      oval(r, cx, cy + 1, 4.5, 2, mix(col, BLACK, 0.45));
      oval(r, cx, cy, 4.5, 2, col);
      r.rect(cx - 1, cy, 2, 1, LIGHT, 0.7);
    }
  playing(r, 57, 27, theirs(n - 1));
  for (let i = 0; i < K.hand; i++) {
    const back = i === K.hand - 1 && k > 0.45 && k < 0.78 ? 1 : 0;
    if (back) continue;
    playing(r, 38 + i * 11, -8 + Math.abs(i - 2) * 1.5, 0, 11, 15, false);
  }
  if (k > 0.42) playing(r, 59, 29, hand[play]);
  if (k > 0.45 && k < 0.78) {
    const x = 82 - (82 - 61) * ease(span(k, 0.45, 0.6));
    const y = -6 + (31 + 6) * ease(span(k, 0.45, 0.6));
    const w = Math.max(1, Math.round(13 * Math.abs(Math.cos(flip * Math.PI))));
    playing(r, x + (13 - w) / 2, y, theirs(n), w, 18, flip > 0.5);
  } else if (k >= 0.78) playing(r, 61, 31, theirs(n));
  for (let i = 0; i < K.hand; i++) {
    const hx = 30 + i * 14;
    const hy = 52 + Math.abs(i - 2) * 1.2;
    if (i === play) {
      if (k < 0.18) {
        if (k < 0.15 && lift > 0.2) oval(r, hx + 6.5, hy + 8, 9, 11, T.glow, 0.15);
        playing(r, hx, hy - lift * 7, hand[i]);
      } else if (k < 0.42) playing(r, hx + (59 - hx) * travel, hy - 7 + (29 - hy + 7) * travel - Math.sin(travel * Math.PI) * 10, hand[i]);
      else if (k > 0.82) playing(r, 10 + (hx - 10) * draw, 24 + (hy - 24) * draw, Math.floor(hash(i * 977 + (counts[i] + 1) * 131) * 24), 13, 18, draw > 0.5);
      continue;
    }
    playing(r, hx, hy, hand[i]);
  }
  segments(r, 4, 66, 5, 1 + (n % 5), T.glow, mix(T.felt, BLACK, 0.3), 3, 3, 1);
};

export const THINKERS: Record<string, Paint> = { rpg, strategy, simulation, farming, city_building, puzzle, card };
