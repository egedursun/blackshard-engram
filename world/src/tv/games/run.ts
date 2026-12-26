import { cloud, hash, hills, loop, mix, sky, stars, wave, type Frame } from "../kit";
import type { Rgb } from "../raster";
import { BLACK, LIGHT, bar, burst, clamp01, frame, heart, line, panel, put, segments, shadow, span, star } from "./kit";
import { GAME_TONES } from "./tones";

export const RUN = {
  platform: { speed: 34, ground: 60, jump: 48, air: 36, high: 22, hop: 14, hero: 34 },
  racing: { horizon: 30, speed: 7, curve: 0.21, lap: 24, rivals: 4, pass: 0.11 },
  action: { ground: 58, hero: 36, pace: 1.15, walk: 50, reach: 17 },
  adventure: { tile: 8, speed: 11, river: 176, chest: 176, heroY: 44 },
};

export type Paint = (f: Frame) => void;

const wrap = (x: number, m: number) => ((x % m) + m) % m;

const HERO = {
  stand: ["..hhh..", ".hhhhh.", ".hvvvh.", ".hhhhh.", "..sss..", ".sssss.", "s.sss.s", "..sss.."],
  runA: [".b...b.", "b.....b"],
  runB: ["..b.b..", "..b.b.."],
  air: [".b...b.", "......."],
};

export const platform: Paint = (f) => {
  const T = GAME_TONES.platform;
  const K = RUN.platform;
  const { r, t } = f;
  const s = t * K.speed;
  const G = K.ground;
  sky(r, T.skyTop, T.skyLow, G);
  for (let k = 0; k < 4; k++) cloud(r, wrap(k * 43 + 9 - s * 0.12, 172) - 30, 5 + (k % 2) * 8, 2, T.cloud);
  hills(r, 50, 7, 24, s * 0.25, T.hillFar, 2);
  hills(r, 58, 4, 11, s * 0.5, T.hillNear, 2);
  for (let y = G; y < r.h; y++)
    for (let x = 0; x < r.w; x++) {
      const wx = x + s;
      const dy = y - G;
      let c: Rgb = dy < 1 ? T.grassLit : dy < 3 ? T.grass : T.dirt;
      if (dy >= 3 && (dy % 4 === 3 || Math.floor(wx + (Math.floor(dy / 4) % 2) * 4) % 8 === 0)) c = T.dirtDark;
      put(r, x, y, c);
    }
  const hw = s + K.hero + 3;
  const first = Math.floor((s - 20) / K.jump);
  let up = 0;
  let pose: "run" | "air" = "run";
  for (let k = first; k < first + 5; k++) {
    const x0 = k * K.jump;
    const mid = x0 + K.air / 2 - s;
    const big = k % 2 === 0;
    const u = (hw - x0) / K.air;
    if (u >= 0 && u <= 1) {
      up = (big ? K.high : K.hop) * 4 * u * (1 - u);
      pose = "air";
    }
    if (big) {
      const bob = Math.abs(wave(t + k, 0.8));
      const sx = mid - 4;
      shadow(r, sx + 4, G, 5, 1);
      r.rect(sx - 1, G - 5 + bob, 9, 5 - bob, T.slime);
      r.rect(sx, G - 6 + bob, 7, 1, T.slime);
      r.rect(sx + 1, G - 5 + bob, 2, 1, T.slimeLit);
      r.rect(sx + 1, G - 4 + bob, 1, 1, BLACK);
      r.rect(sx + 5, G - 4 + bob, 1, 1, BLACK);
      for (const cu of [0.28, 0.5, 0.72]) {
        const cx = x0 + cu * K.air - s;
        const cy = G - 6 - K.high * 4 * cu * (1 - cu);
        const got = hw - (x0 + cu * K.air);
        if (got < 0) {
          const w = Math.max(1, Math.round(Math.abs(Math.cos(t * 5 + cu * 7)) * 3));
          r.rect(cx - w / 2, cy - 2, w, 5, T.coin);
          r.rect(cx - w / 2, cy - 2, 1, 5, T.coinEdge);
        } else if (got < 10) star(r, cx, cy, got < 5 ? 2 : 1, LIGHT, 1 - got / 10);
      }
    } else {
      const bx = x0 + K.air / 2 - 4 - s;
      const by = G - K.hop - 10 - 8;
      const bump = u > 0.4 && u < 0.6 ? Math.round(2 * (1 - Math.abs(u - 0.5) / 0.1)) : 0;
      const used = u >= 0.5;
      for (const [dx, gold] of [
        [-8, false],
        [0, true],
        [8, false],
      ] as [number, boolean][]) {
        const y = by - (dx === 0 ? bump : 0);
        const c = gold ? (used ? T.used : T.gold) : T.brick;
        r.rect(bx + dx, y, 8, 8, c);
        r.rect(bx + dx, y + 7, 8, 1, gold ? (used ? BLACK : T.goldDark) : T.brickDark);
        if (gold && !used) {
          const glint = loop(t, 1.2) < 0.15 ? LIGHT : T.goldDark;
          r.rect(bx + dx + 3, y + 2, 2, 2, glint);
          r.rect(bx + dx + 3, y + 5, 2, 1, glint);
        } else if (!gold) {
          r.rect(bx + dx, y + 3, 8, 1, T.brickDark);
          r.rect(bx + dx + 4, y, 1, 3, T.brickDark);
          r.rect(bx + dx + 1, y + 4, 1, 3, T.brickDark);
        }
      }
      if (u >= 0.5 && u <= 1.15) {
        const k2 = clamp01((u - 0.5) / 0.6);
        const cy = by - 4 - Math.sin(k2 * Math.PI) * 14;
        if (k2 < 0.85) {
          const w = Math.max(1, Math.round(Math.abs(Math.cos(t * 12)) * 3));
          r.rect(bx + 4 - w / 2, cy, w, 5, T.coin);
        } else star(r, bx + 4, cy, 2, LIGHT, 0.8);
      }
    }
  }
  const hx = K.hero;
  const hy = G - 10 - up;
  if (up > 0) shadow(r, hx + 3.5, G, 3 - up / 12, 1, 0.3);
  const step = Math.floor(t * 9) % 2 === 0;
  const legs = pose === "air" ? HERO.air : step ? HERO.runA : HERO.runB;
  const body = pose === "air" ? HERO.stand.map((row, i) => (i === 6 ? "s.sss.s" : row)) : HERO.stand;
  r.sprite(hx, hy, [...body, ...legs], { h: T.hero, v: T.visor, s: T.suit, b: T.boot });
  if (pose === "air") {
    r.rect(hx - 1, hy + 4, 1, 2, T.suit);
    r.rect(hx + 7, hy + 4, 1, 2, T.suit);
  }
  const passed = Math.max(0, Math.floor((hw - K.air * 0.5) / K.jump));
  const coins = passed * 2;
  r.rect(3, 3, 3, 5, T.coin);
  r.rect(3, 3, 1, 5, T.coinEdge);
  segments(r, 8, 4, 10, coins % 11, T.coin, mix(T.skyTop, BLACK, 0.3), 2, 3, 1);
  for (let k = 0; k < 3; k++) heart(r, 108 + k * 6, 3, T.heart);
  bar(r, 48, 4, 32, 2, loop(s, 1400), T.grassLit, mix(T.skyTop, BLACK, 0.4));
};

export const racing: Paint = (f) => {
  const T = GAME_TONES.racing;
  const K = RUN.racing;
  const { r, t } = f;
  const H = K.horizon;
  const bend = Math.sin(t * K.curve) * 1.1 + Math.sin(t * K.curve * 2.3) * 0.5;
  const sway = bend * 26;
  sky(r, T.skyTop, T.skyLow, H);
  r.disc(64 - sway * 0.8, H - 2, 11, T.sun);
  for (let k = 0; k < 4; k++) r.rect(50 - sway * 0.8, H - 10 + k * 3, 30, 1, mix(T.skyLow, T.sun, 0.4));
  hills(r, H, 7, 16, -sway * 2 + 40, T.far, 2);
  hills(r, H + 1, 3, 9, -sway * 3.5 + 10, T.near, 2);
  const run = t * K.speed;
  const centre = (p: number) => 64 + sway * (1 - p) * (1 - p) * 1.6 - bend * 6 * p;
  const half = (p: number) => 3 + 58 * p;
  for (let y = H; y < r.h; y++) {
    const p = (y - H + 1) / (r.h - H);
    const z = 1 / p;
    const band = Math.floor(z * 1.6 + run) % 2 === 0;
    const c = centre(p);
    const w = half(p);
    const rum = Math.max(1, w * 0.12);
    r.rect(0, y, r.w, 1, band ? T.grassA : T.grassB);
    r.rect(c - w - rum, y, (w + rum) * 2, 1, band ? T.rumbleA : T.rumbleB);
    r.rect(c - w, y, w * 2, 1, band ? T.roadA : T.roadB);
    if (band) for (const l of [-1 / 3, 1 / 3]) r.rect(c + l * w - Math.max(0.5, w * 0.02), y, Math.max(1, w * 0.04), 1, T.lane);
  }
  type Car = { p: number; lane: number; c: Rgb };
  const cars: Car[] = [];
  for (let i = 0; i < K.rivals; i++) {
    const u = loop(t * K.pass + i / K.rivals, 1);
    const p = 0.03 + u * u * 1.25;
    if (p > 1.15) continue;
    cars.push({ p, lane: i % 2 ? 0.42 : -0.42, c: T.rivals[i % T.rivals.length] });
  }
  cars.sort((a, b) => a.p - b.p);
  const car = (x: number, y: number, s: number, c: Rgb, dark: Rgb, lit: boolean) => {
    const w = Math.max(2, Math.round(26 * s));
    const h = Math.max(1, Math.round(13 * s));
    const x0 = Math.round(x - w / 2);
    const y0 = Math.round(y - h);
    if (w < 5) {
      r.rect(x0, y0, w, h, c);
      return;
    }
    shadow(r, x, y, w * 0.55, Math.max(1, h * 0.15), 0.4);
    r.rect(x0, y0 + h * 0.6, Math.ceil(w * 0.18), Math.ceil(h * 0.4), T.tyre);
    r.rect(x0 + w - Math.ceil(w * 0.18), y0 + h * 0.6, Math.ceil(w * 0.18), Math.ceil(h * 0.4), T.tyre);
    r.rect(x0 + w * 0.08, y0 + h * 0.3, w * 0.84, h * 0.55, c);
    r.rect(x0 + w * 0.22, y0, w * 0.56, h * 0.36, dark);
    r.rect(x0 + w * 0.27, y0 + h * 0.06, w * 0.46, h * 0.24, T.glass);
    r.rect(x0 + w * 0.08, y0 + h * 0.3, w * 0.84, Math.max(1, h * 0.08), mix(c, LIGHT, 0.4));
    r.rect(x0 + w * 0.12, y0 + h * 0.5, w * 0.16, Math.max(1, h * 0.12), lit ? T.tail : dark);
    r.rect(x0 + w * 0.72, y0 + h * 0.5, w * 0.16, Math.max(1, h * 0.12), lit ? T.tail : dark);
    r.rect(x0 + w * 0.05, y0 + h * 0.82, w * 0.9, Math.max(1, h * 0.06), dark);
  };
  for (const c of cars) {
    const p = Math.min(c.p, 1);
    const y = H + c.p * (r.h - H);
    car(centre(p) + c.lane * half(p) * (1 + Math.max(0, c.p - 0.75) * 1.6), y, c.p, c.c, mix(c.c, BLACK, 0.45), c.p > 0.3);
  }
  const steer = -bend * 3;
  car(64 + steer, 70, 1.15, T.car, T.carDark, true);
  if (loop(t, 0.16) < 0.5) {
    r.rect(64 + steer - 9, 70, 2, 1, T.tail);
    r.rect(64 + steer + 7, 70, 2, 1, T.tail);
  }
  const lapK = loop(t, K.lap);
  const laps = Math.floor(t / K.lap) % 3;
  segments(r, 3, 3, 3, laps + 1, T.hud, T.hudOff, 4, 2, 1);
  bar(r, 3, 7, 26, 2, lapK, T.hud, BLACK);
  const passes = Math.floor(t * K.pass * K.rivals);
  const place = Math.max(0, 5 - (passes % 6));
  for (let k = 0; k < 6; k++) r.rect(110, 3 + k * 3, k === place ? 15 : 9, 2, k === place ? T.you : T.hudOff);
  const rpm = 0.55 + 0.4 * loop(t, 2.6) - (loop(t, 2.6) > 0.94 ? 0.3 : 0);
  segments(r, 118, 68, 8, Math.round(rpm * 8), T.hud, T.hudOff, 5, 1, 1, true);
  r.rect(119, 60, 4, 1, T.you);
  panel(r, 2, 52, 18, 14, BLACK, T.hudOff, 0.85);
  const track = (a: number): [number, number] => [11 + Math.cos(a) * 6 + Math.cos(a * 2) * 1.5, 59 + Math.sin(a) * 4];
  for (let k = 0; k < 28; k++) {
    const [x, y] = track((k / 28) * Math.PI * 2);
    r.set(x, y, LIGHT, 0.6);
  }
  const [mx, my] = track(lapK * Math.PI * 2);
  r.rect(mx - 0.5, my - 0.5, 2, 2, T.you);
};

const FOE = ["..aaaa..", ".aaaaaa.", ".aeaaea.", ".aaaaaa.", "..aaaa..", ".aaaaaa.", "aaaaaaaa", "a.aaaa.a", "..a..a..", ".aa..aa."];

const NINJA = {
  top: ["...hhh...", "..hhhhh..", "..hhvvv..", "..hhhhh..", "..sssss..", ".bbbbbbb.", "bbbbbbbbb", "b.bbbbb.b", "..bbbbb.."],
  standA: ["..bb.bb..", "..bb..bb.", ".bb....bb"],
  standB: ["..bb.bb..", "..bb.bb..", "..bb.bb.."],
  lunge: ["..bb..bb.", ".bb....bb", "bb......b"],
};

export const action: Paint = (f) => {
  const T = GAME_TONES.action;
  const K = RUN.action;
  const { r, t } = f;
  const G = K.ground;
  const n = Math.floor(t / K.pace);
  const k = t / K.pace - n;
  const hit = k > 0.62 && k < 0.7;
  const shake = k > 0.62 && k < 0.72 ? (Math.floor(t * 40) % 2 ? 1 : -1) : 0;
  sky(r, T.skyTop, T.skyLow, G);
  stars(r, 26, 17, t * 2, 30);
  r.disc(100, 13, 7, T.moon);
  r.disc(103, 11, 6, mix(T.skyTop, T.skyLow, 0.2));
  const drift = t * 10;
  for (let i = 0; i < 12; i++) {
    const x = wrap(i * 13 - drift * 0.4, 156) - 14;
    const h = 14 + hash(i * 7) * 18;
    r.rect(x + shake, G - h - 4, 12, h + 4, T.city);
    for (let j = 0; j < h - 4; j += 4) for (let w = 2; w < 11; w += 3) if (hash(i * 97 + j * 5 + w) > 0.6) r.rect(x + w + shake, G - h + j, 1, 2, hash(i + j) > 0.5 ? T.window : T.windowB);
  }
  for (let i = 0; i < 8; i++) {
    const x = wrap(i * 21 - drift, 168) - 20;
    const h = 6 + hash(i * 3 + 1) * 10;
    r.rect(x + shake, G - h, 19, h, T.cityNear);
    r.rect(x + 3 + shake, G - h - 3, 2, 3, T.cityNear);
    if (hash(i) > 0.4) r.rect(x + 2 + shake, G - h + 2, 6, 1, T.neon, 0.7 + 0.3 * wave(t + i, 1.4));
  }
  r.rect(0, G, r.w, r.h - G, T.roof);
  r.rect(0, G, r.w, 1, T.neon);
  for (let x = 0; x < r.w; x += 16) r.rect(wrap(x - drift * 1.6, 144) - 8, G + 4, 8, 1, mix(T.roof, T.neon, 0.25));
  for (let i = 0; i < 60; i++) {
    const x = wrap(hash(i) * 140 - t * 30 - hash(i + 3) * 10, 150) - 10;
    const y = wrap(hash(i + 9) * 80 + t * 120 * (0.7 + hash(i + 4) * 0.5), 80) - 6;
    line(r, x, y, x - 1, y + 3, T.rain, 0.35);
  }
  const hx = K.hero + shake;
  const strike = k > 0.5 && k < 0.78;
  const lean = strike ? 3 : 0;
  const bob = strike ? 0 : Math.round(Math.abs(wave(t, 0.5)));
  r.disc(hx + 5, G - 8, 12, T.neon, 0.08);
  shadow(r, hx + 5, G + 1, 7, 1.3, 0.55);
  const legs = strike ? NINJA.lunge : Math.floor(t * 6) % 2 ? NINJA.standA : NINJA.standB;
  const rows = [...NINJA.top, ...legs];
  const tail = Math.round(wave(t, 0.4) * 1.5);
  r.rect(hx - 4 + lean, G - 13 + bob + tail, 6, 1, T.scarf);
  r.rect(hx - 7 + lean, G - 12 + bob - tail, 4, 1, T.scarf);
  r.sprite(hx - 1 + lean, G - rows.length + bob, rows, { h: T.neon, s: T.neon, b: T.neon, v: T.neon });
  r.sprite(hx + lean, G - rows.length + bob, rows, { h: T.hero, s: T.scarf, b: T.heroDark, v: T.blade });
  const hand: [number, number] = [hx + 8 + lean, G - 9 + bob];
  if (strike) {
    const sk = span(k, 0.5, 0.72);
    const a0 = -Math.PI * 0.75 + sk * Math.PI * 1.2;
    for (let j = 0; j < 14; j++) {
      const a = a0 - j * 0.1;
      for (let w = 0; w < 3; w++) r.set(hand[0] + Math.cos(a) * (14 - w), hand[1] + Math.sin(a) * (14 - w), mix(LIGHT, T.blade, j / 14 + w * 0.2), 1 - j / 15);
    }
    line(r, hand[0], hand[1], hand[0] + Math.cos(a0) * 13, hand[1] + Math.sin(a0) * 13, LIGHT);
  } else line(r, hand[0], hand[1], hand[0] + 4, hand[1] - 8, T.blade);
  for (let j = 0; j < 3; j++) {
    const m = n + j;
    const local = t / K.pace - m;
    const x = K.hero + K.reach + (0.62 - local) * K.walk + j * 5;
    if (local < 0.62) {
      if (x > r.w + 8) continue;
      const step = Math.floor((t + j) * 8) % 2;
      shadow(r, x + 4 + shake, G + 1, 5, 1, 0.5);
      r.sprite(x + shake - 1, G - FOE.length - step, FOE, { a: T.neon });
      r.sprite(x + shake, G - FOE.length - step, FOE, { a: T.foe, e: T.foeEye });
    } else if (local < 1.4) burst(r, K.hero + K.reach + 4, G - 6, (local - 0.62) / 0.7, m * 31, T.foeEye, T.neon, 18, 18, 0.6);
  }
  if (hit) r.rect(0, 0, r.w, r.h, LIGHT, 0.18);
  const combo = (n % 8) + k;
  bar(r, 4, 4, 30, 3, 0.82 + 0.1 * wave(t, 7), T.hp);
  bar(r, 4, 9, 22, 1, loop(t, 9), T.energy);
  segments(r, 92, 4, 8, Math.floor(combo), T.combo, mix(T.roof, T.combo, 0.25), 3, 3, 1);
  if (hit) frame(r, 90, 2, 34, 7, T.combo);
};

const PACK = ["..h..", ".hhh.", ".sss.", "ccccc", "cpppc", ".ccc.", ".b.b."];
const PACK_B = ["..h..", ".hhh.", ".sss.", "ccccc", "cpppc", ".ccc.", "..b.b"];

export const adventure: Paint = (f) => {
  const T = GAME_TONES.adventure;
  const K = RUN.adventure;
  const { r, t } = f;
  const cam = t * K.speed;
  const path = (v: number) => 64 + Math.sin(v * 0.021) * 26 + Math.sin(v * 0.057) * 8;
  const river = (v: number) => wrap(v, K.river);
  for (let y = 0; y < r.h; y++) {
    const v = cam + (r.h - y);
    const px = path(v);
    const rv = river(v);
    for (let x = 0; x < r.w; x++) {
      const d = Math.abs(x - px);
      let c: Rgb = (Math.floor(x / K.tile) + Math.floor(v / K.tile)) % 2 ? T.grassA : T.grassB;
      const n = hash(Math.floor(x / 2) * 977 + Math.floor(v / 2) * 131);
      if (n > 0.985) c = T.flower;
      else if (n > 0.975) c = T.flowerB;
      if (d < 7) c = d > 5.6 ? T.pathEdge : T.path;
      if (rv > 120 && rv < 136) {
        const edge = rv < 122 || rv > 134;
        const shimmer = hash(Math.floor(x / 3) * 7 + Math.floor((v + t * 6) / 2) * 13) > 0.9;
        c = edge ? T.bank : shimmer ? T.waterLit : T.water;
        if (d < 8) c = Math.floor(rv) % 3 === 0 ? T.plankDark : T.plank;
      }
      put(r, x, y, c);
    }
  }
  const tile = 12;
  const v0 = Math.floor(cam / tile) - 1;
  for (let j = v0 + 9; j >= v0; j--)
    for (let i = -1; i < 12; i++) {
      const h = hash(i * 7919 + j * 104729);
      if (h < 0.55) continue;
      const v = j * tile + hash(h * 1e6) * 6;
      const x = i * tile + hash(h * 3e6) * 8;
      const rv = river(v);
      if (Math.abs(x - path(v)) < 16 || (rv > 112 && rv < 146)) continue;
      const y = r.h - (v - cam);
      if (h > 0.9) {
        r.disc(x, y, 3, T.rock);
        r.rect(x - 1, y - 2, 2, 1, LIGHT);
        continue;
      }
      shadow(r, x + 2, y + 4, 6, 2, 0.3);
      r.rect(x - 1, y, 3, 4, T.trunk);
      r.disc(x, y - 3, 6, T.tree);
      r.disc(x - 1.5, y - 4.5, 3.5, T.treeLit);
    }
  const hv = cam + (r.h - K.heroY);
  for (let m = Math.floor((cam - 20) / K.chest); m <= Math.floor((cam + 90) / K.chest); m++) {
    const v = m * K.chest + 60;
    const x = path(v) + 13;
    const y = r.h - (v - cam);
    const open = hv > v - 6;
    const since = (hv - (v - 6)) / K.speed;
    shadow(r, x + 1, y + 4, 5, 1.5);
    r.rect(x - 4, y - 2, 9, 6, T.chest);
    r.rect(x - 4, y, 9, 1, T.chestBand);
    if (open) {
      r.rect(x - 4, y - 5, 9, 3, mix(T.chest, BLACK, 0.3));
      if (since < 2.2) {
        const a = 1 - since / 2.2;
        for (let q = 0; q < 5; q++) line(r, x, y - 2, x + (q - 2) * 4, y - 12 - (q % 2) * 3, T.glow, a * 0.7);
        r.rect(x - 1, y - 4 - since * 4, 3, 3, T.chestBand);
        star(r, x, y - 6 - since * 4, 2, LIGHT, a);
      }
    } else {
      r.rect(x - 4, y - 4, 9, 2, mix(T.chest, LIGHT, 0.2));
      r.rect(x, y - 1, 1, 2, T.chestBand);
    }
  }
  const hx = path(hv) - 2;
  const hy = K.heroY - 6;
  shadow(r, hx + 2.5, hy + 7, 3, 1, 0.35);
  r.sprite(hx, hy, Math.floor(t * 6) % 2 ? PACK : PACK_B, { h: T.hair, s: T.skin, c: T.cloak, p: T.pack, b: BLACK });
  for (let k = 0; k < 3; k++) heart(r, 3 + k * 6, 3, T.heart, k < 2 || loop(t, 1.6) < 0.5);
  panel(r, 104, 2, 22, 16, T.map, LIGHT, 0.75);
  for (let k = 0; k < 14; k++) r.set(115 + (path(cam + k * 12) - 64) / 6, 16 - k, T.path);
  r.rect(114 + (path(hv) - 64) / 6, 14, 2, 2, T.heart);
  panel(r, 3, 61, 9, 9, T.map, LIGHT, 0.75);
  line(r, 5, 67, 9, 63, T.waterLit);
  r.rect(5, 66, 2, 1, T.chestBand);
};

export const RUNNERS: Record<string, Paint> = { platform, racing, action, adventure };

