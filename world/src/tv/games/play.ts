import { hash, hills, loop, mix, sky, wave } from "../kit";
import type { Raster, Rgb } from "../raster";
import { BLACK, LIGHT, bar, burst, clamp01, ease, field, frame, line, lit, oval, panel, put, putRgb, rbar, ring, scanlines, segments, shadow, span, star, still, tri, vignette } from "./kit";
import type { Paint } from "./run";
import { GAME_TONES } from "./tones";

export const PLAY = {
  sports: { match: 12, goal: 7.6, wipe: 10.6, pitch: 300, top: 20, bottom: 66 },
  fighting: { round: 12, ground: 63, ko: 8.8 },
  shooter: { horizon: 36, wave: 1.5, fire: 0.55, ammo: 12 },
  survival: { fire: [62, 42] as [number, number], swing: 0.9, pile: 20 },
  horror: { focal: 40, far: 13, walk: 0.45, scare: 9 },
  rhythm: { bpm: 132, hit: 60, top: 6, lead: 2.6 },
  retro: { wave: 18, shot: 0.8, start: 1 },
};

const wrap = (x: number, m: number) => ((x % m) + m) % m;

const TREES: [number, number, number][] = [
  [8, 10, 9],
  [26, 4, 8],
  [104, 8, 10],
  [122, 24, 9],
  [6, 40, 8],
  [116, 54, 10],
  [20, 66, 9],
  [92, 70, 8],
  [52, 2, 7],
  [76, 6, 8],
];

type Point = [number, number, number];

const PASSES: Point[] = [
  [0, 150, 43],
  [1.2, 172, 30],
  [2.5, 198, 54],
  [3.7, 222, 36],
  [4.9, 242, 50],
  [5.9, 262, 31],
  [7.0, 279, 45],
  [7.6, 303, 41],
];
const OWNER = [0, 1, 2, 3, 1, 4, 2];

function along(pts: Point[], t: number): [number, number, number] {
  if (t <= pts[0][0]) return [pts[0][1], pts[0][2], 0];
  for (let i = 0; i < pts.length - 1; i++) {
    const [a, ax, ay] = pts[i];
    const [b, bx, by] = pts[i + 1];
    if (t <= b) {
      const u = (t - a) / (b - a);
      const d = Math.hypot(bx - ax, by - ay);
      return [ax + (bx - ax) * u, ay + (by - ay) * u, Math.sin(u * Math.PI) * d * 0.06];
    }
  }
  const last = pts[pts.length - 1];
  return [last[1], last[2], 0];
}

function footballer(r: Raster, x: number, y: number, shirt: Rgb, dark: Rgb, skin: Rgb, t: number, run: boolean, jump = 0): void {
  shadow(r, x + 1.5, y + 6, 2.5, 0.8, 0.4);
  const yy = y - jump;
  r.rect(x, yy, 3, 2, skin);
  r.rect(x, yy + 2, 3, 2, shirt);
  r.rect(x, yy + 4, 3, 1, dark);
  const step = run && Math.floor(t * 8 + x) % 2;
  r.rect(x + (step ? 0 : 0), yy + 5, 1, 1, skin);
  r.rect(x + 2, yy + 5, 1, 1, skin);
  if (step) r.set(x + 1, yy + 5, skin);
}

export const sports: Paint = (f) => {
  const T = GAME_TONES.sports;
  const K = PLAY.sports;
  const { r, t } = f;
  const m = Math.floor(t / K.match);
  const k = t - m * K.match;
  const [bx, by, bh] = along(PASSES, Math.min(k, K.goal));
  const cam = Math.max(0, Math.min(K.pitch + 12 - r.w, bx - 64));
  for (let y = 0; y < 14; y++) r.rect(0, y, r.w, 1, mix(T.stand, BLACK, y / 30));
  for (let y = 2; y < 13; y += 3)
    for (let x = 0; x < r.w; x += 3) {
      const wx = Math.floor(x + cam * 0.6);
      const c = T.crowd[Math.floor(hash(wx * 13 + y) * T.crowd.length)];
      const cheer = k > K.goal && k < K.wipe && hash(wx + y) > 0.4 ? Math.round(wave(t * 2 + wx * 0.1, 0.5)) : 0;
      r.rect(x - (cam * 0.6) % 3, y - cheer, 2, 2, mix(c, T.stand, 0.35));
    }
  for (let x = 0; x < r.w; x++) {
    const wx = x + cam;
    r.rect(x, 14, 1, 4, Math.floor(wx / 24) % 2 ? T.home : T.away);
    r.set(x, 14, LIGHT, 0.3);
  }
  for (let y = 18; y < r.h; y++)
    for (let x = 0; x < r.w; x++) {
      const wx = x + cam;
      r.set(x, y, Math.floor(wx / 16) % 2 ? T.grassA : T.grassB);
    }
  const X = (wx: number) => wx - cam;
  r.rect(0, K.top, r.w, 1, T.line);
  r.rect(0, K.bottom, r.w, 1, T.line);
  r.rect(X(150), K.top, 1, K.bottom - K.top, T.line);
  for (let a = 0; a < 96; a++) r.set(X(150) + Math.cos((a / 96) * Math.PI * 2) * 13, 43 + Math.sin((a / 96) * Math.PI * 2) * 9, T.line);
  r.rect(X(6), K.top, 1, K.bottom - K.top, T.line);
  r.rect(X(294), K.top, 1, K.bottom - K.top, T.line);
  frame(r, X(266), 28, 29, 31, T.line);
  frame(r, X(6), 28, 29, 31, T.line);
  const net = (gx: number, dir: number, bulge: number) => {
    for (let y = 34; y <= 50; y += 2) line(r, X(gx), y, X(gx + dir * (6 + bulge * Math.sin(((y - 34) / 16) * Math.PI))), y, T.net, 0.55);
    for (let q = 0; q <= 6; q += 2) line(r, X(gx + dir * q), 34, X(gx + dir * q), 50, T.net, 0.55);
    r.rect(X(gx) - 1, 33, 2, 19, LIGHT);
  };
  const bulge = k > K.goal && k < K.goal + 1 ? Math.sin(span(k, K.goal, K.goal + 1) * Math.PI) * 3 : 0;
  net(294, 1, bulge);
  net(6, -1, 0);
  const holder = Math.min(OWNER.length - 1, Math.max(0, PASSES.findIndex((p) => p[0] > k) - 1));
  const celebrate = k > K.goal && k < K.wipe;
  for (let p = 0; p < 5; p++) {
    const own = PASSES.slice(0, OWNER.length)
      .map((pt, i) => [pt, i] as [Point, number])
      .filter(([, i]) => OWNER[i] === p)
      .map(([pt]) => [pt[0] - 0.4, pt[1] - 3, pt[2] - 2] as Point);
    const start: Point = [-1, own[0][1] - 24, own[0][2] + (p - 2) * 4];
    const route: Point[] = [start, ...own, [K.goal + 0.6, own[own.length - 1][1] + 10, own[own.length - 1][2]]];
    const [px, py] = along(route, Math.min(k, K.goal + 0.6));
    footballer(r, X(px), py, T.home, T.homeDark, T.skin, t, k < K.goal, celebrate ? Math.abs(Math.sin((t + p) * 6)) * 3 : 0);
    if (!celebrate && p === OWNER[holder] && k < K.goal) tri(r, X(px), py - 5, X(px) + 3, py - 5, X(px) + 1.5, py - 3, T.marker);
  }
  for (let p = 0; p < 4; p++) {
    const dx = 16 + p * 7 + Math.sin(t + p) * 3;
    const px = Math.min(286, bx + dx);
    const py = 26 + p * 12 + (by - 43) * 0.4 + Math.sin(t * 1.3 + p * 2) * 2;
    footballer(r, X(px), py, T.away, T.awayDark, T.skin, t, true);
  }
  const keeper = k < K.goal ? Math.max(36, Math.min(47, by - 3)) : 36 + span(k, K.goal - 0.2, K.goal + 0.4) * 10;
  footballer(r, X(289), keeper, T.marker, T.awayDark, T.skin, t, false);
  if (k <= K.goal + 2.4) {
    const [gx, gy, gh] = k > K.goal ? [303 + Math.sin(span(k, K.goal, K.goal + 1) * Math.PI) * 2, 41, 0] : [bx, by, bh];
    shadow(r, X(gx) + 1, gy + 2, 1.5, 0.6, 0.4);
    r.rect(X(gx), gy - gh, 2, 2, T.ball);
    r.set(X(gx) + 1, gy - gh + 1, BLACK, 0.5);
  }
  if (celebrate)
    for (let q = 0; q < 40; q++) {
      const cx = wrap(hash(q) * 140 + Math.sin(t * 2 + q) * 4, 132);
      const cy = wrap(hash(q + 40) * 80 + (k - K.goal) * (18 + hash(q + 7) * 14), 80) - 6;
      r.rect(cx, cy, 1, 2, T.crowd[q % T.crowd.length]);
    }
  if (k > K.wipe) {
    const w = span(k, K.wipe, K.match);
    const edge = w < 0.5 ? w * 2 : (w - 0.5) * 2;
    for (let y = 0; y < r.h; y++)
      for (let x = 0; x < r.w; x++) {
        const d = (x + y * 0.6) / 172;
        const covered = w < 0.5 ? d < edge : d > edge;
        if (covered) r.set(x, y, (Math.floor((x + y) / 6) % 2 ? T.home : T.homeDark) as Rgb);
      }
  }
  const goals = (m % 5) + (k > K.goal ? 1 : 0);
  panel(r, 2, 21, 34, 9, T.ui, mix(T.ui, LIGHT, 0.4), 0.88);
  r.rect(4, 23, 4, 5, T.home);
  segments(r, 9, 24, 5, goals, LIGHT, mix(T.ui, LIGHT, 0.2), 1, 3, 1);
  r.rect(20, 23, 4, 5, T.away);
  segments(r, 25, 24, 5, 1 + (m % 2), LIGHT, mix(T.ui, LIGHT, 0.2), 1, 3, 1);
  bar(r, 100, 23, 24, 2, loop(t, 90), T.marker, T.ui);
  panel(r, 44, 61, 40, 10, T.radar, mix(T.radar, LIGHT, 0.4), 0.9);
  r.rect(64, 62, 1, 8, mix(T.radar, LIGHT, 0.3));
  const R = (wx: number, wy: number): [number, number] => [45 + (wx / K.pitch) * 38, 62 + ((wy - K.top) / (K.bottom - K.top)) * 8];
  const [rx, ry] = R(bx, by);
  r.set(rx, ry, LIGHT);
  for (let p = 0; p < 4; p++) {
    const [ax, ay] = R(bx - 20 + p * 6, 30 + p * 9);
    r.set(ax, ay, T.home);
    const [cx, cy] = R(Math.min(290, bx + 16 + p * 7), 26 + p * 12);
    r.set(cx, cy, T.away);
  }
};

type Move = { at: number; who: 0 | 1; kind: "punch" | "kick"; land: boolean };

const BOUT: Move[] = [
  { at: 0.9, who: 0, kind: "punch", land: true },
  { at: 1.7, who: 1, kind: "punch", land: false },
  { at: 2.4, who: 1, kind: "kick", land: true },
  { at: 3.3, who: 0, kind: "kick", land: true },
  { at: 4.1, who: 0, kind: "punch", land: true },
  { at: 5.0, who: 1, kind: "punch", land: true },
  { at: 5.7, who: 1, kind: "kick", land: false },
  { at: 6.5, who: 0, kind: "punch", land: true },
  { at: 7.3, who: 0, kind: "kick", land: true },
  { at: 8.1, who: 1, kind: "punch", land: true },
  { at: 8.8, who: 0, kind: "kick", land: true },
];

type Pose = "idle" | "punch" | "kick" | "block" | "hit" | "down";

function fighter(r: Raster, x: number, g: number, dir: number, pose: Pose, body: Rgb, belt: Rgb, skin: Rgb, t: number, flash: boolean): void {
  const c = flash ? LIGHT : body;
  const s = flash ? LIGHT : skin;
  const px = (dx: number, dy: number, w: number, h: number, col: Rgb) => r.rect(dir > 0 ? x + dx : x - dx - w, g + dy, w, h, col);
  shadow(r, x, g + 1, pose === "down" ? 10 : 7, 1.4, 0.45);
  if (pose === "down") {
    px(-8, -4, 12, 4, c);
    px(4, -4, 4, 4, s);
    px(-12, -2, 5, 2, c);
    return;
  }
  const bob = pose === "idle" ? Math.round(Math.abs(wave(t, 0.7))) : 0;
  const lean = pose === "hit" ? -2 : pose === "punch" ? 1 : 0;
  const y = bob;
  if (pose === "kick") {
    px(-3, -9, 3, 9, c);
    px(-1, -11, 13, 3, c);
    px(11, -12, 2, 3, s);
  } else {
    px(-4, -9 + y, 3, 9 - y, c);
    px(1, -9 + y, 3, 9 - y, c);
    px(-5, -1, 4, 1, s);
    px(1, -1, 4, 1, s);
  }
  px(-3 + lean, -18 + y, 7, 9, c);
  px(-3 + lean, -10 + y, 7, 1, belt);
  px(-2 + lean, -23 + y, 5, 5, s);
  px(-2 + lean, -24 + y, 5, 2, belt);
  px(2 + lean, -21 + y, 1, 1, BLACK);
  if (pose === "punch") {
    px(3, -17, 10, 2, c);
    px(13, -18, 3, 3, s);
    px(-1, -14, 3, 2, s);
  } else if (pose === "block") {
    px(3 + lean, -22 + y, 2, 7, c);
    px(4 + lean, -23 + y, 2, 2, s);
  } else {
    px(3 + lean, -17 + y, 4, 2, c);
    px(6 + lean, -19 + y, 2, 2, s);
    px(2 + lean, -14 + y, 3, 2, c);
    px(4 + lean, -15 + y, 2, 2, s);
  }
}

export const fighting: Paint = (f) => {
  const T = GAME_TONES.fighting;
  const K = PLAY.fighting;
  const { r, t } = f;
  const n = Math.floor(t / K.round);
  const k = t - n * K.round;
  const G = K.ground;
  sky(r, T.skyTop, T.skyLow, 34);
  r.disc(64, 30, 10, T.sun, 0.9);
  hills(r, 32, 5, 14, 20, T.hills, 2);
  r.rect(0, 30, r.w, 22, T.wall);
  for (let y = 30; y < 52; y += 4) for (let x = (y / 4) % 2 ? 0 : 6; x < r.w; x += 12) r.rect(x, y, 11, 3, T.wallDark, 0.35);
  for (let q = 0; q < 4; q++) {
    const x = 10 + q * 32;
    r.rect(x, 32, 8, 14, T.banner);
    tri(r, x, 46, x + 8, 46, x + 4, 50, T.banner);
    r.rect(x + 3, 36, 2, 5, T.sun, 0.8);
  }
  for (let x = 0; x < r.w; x += 4) {
    const cheer = Math.round(Math.abs(wave(t * 1.5 + x * 0.17, 0.6)) * (k > K.ko && k < K.round - 1 ? 2 : 1));
    r.disc(x + 2, 29 - cheer, 2, T.crowd);
  }
  for (let y = 52; y < r.h; y++) r.rect(0, y, r.w, 1, (y - 52) % 5 === 0 ? T.floorDark : T.floor);
  for (let q = -8; q <= 8; q++) line(r, 64 + q * 8, 52, 64 + q * 16, r.h, T.floorDark, 0.6);
  const sway = Math.sin(k * 1.3) * 3;
  const pos: [number, number] = [46 + sway, 82 - sway];
  const hp: [number, number] = [1, 1];
  const trail: [number, number] = [1, 1];
  const pose: [Pose, Pose] = ["idle", "idle"];
  const flash: [boolean, boolean] = [false, false];
  let spark: [number, number, number] | null = null;
  for (const mv of BOUT) {
    const d = (1 - mv.who) as 0 | 1;
    const dt = k - mv.at;
    const dmg = mv.who === 0 ? 0.2 : 0.15;
    if (mv.land && dt >= 0) {
      hp[d] -= dmg;
      trail[d] -= dmg * clamp01((dt - 0.3) / 0.5);
    }
    if (dt >= -0.12 && dt < 0.22) {
      pose[mv.who] = mv.kind;
      pos[mv.who] += (mv.who === 0 ? 1 : -1) * 4 * Math.sin(clamp01((dt + 0.12) / 0.34) * Math.PI);
    }
    if (dt >= 0 && dt < 0.4) {
      if (mv.land) {
        pose[d] = "hit";
        flash[d] = dt < 0.12;
        pos[d] += (d === 0 ? -1 : 1) * 6 * Math.sin(clamp01(dt / 0.4) * Math.PI);
        if (dt < 0.18) spark = [(pos[0] + pos[1]) / 2, G - (mv.kind === "kick" ? 11 : 17), dt / 0.18];
      } else pose[d] = "block";
    }
  }
  for (let q = 0; q < 2; q++) trail[q] = Math.max(hp[q], trail[q]);
  const ko = k > K.ko + 0.2;
  if (ko) pose[1] = "down";
  if (ko) pos[1] = 92;
  const refill = ease(span(k, 0, 0.7));
  fighter(r, pos[1], G, -1, pose[1], T.two, T.twoBelt, T.skinB, t + 0.3, flash[1]);
  fighter(r, pos[0], G, 1, pose[0], T.one, T.oneBelt, T.skin, t, flash[0]);
  if (spark) {
    const [sx, sy, sk] = spark;
    star(r, sx, sy, Math.round(4 * (1 - sk)) + 1, T.spark);
    for (let q = 0; q < 6; q++) r.set(sx + Math.cos(q) * sk * 8, sy + Math.sin(q) * sk * 6, T.spark, 1 - sk);
  }
  if (k > K.ko && k < K.ko + 0.25) r.rect(0, 0, r.w, r.h, LIGHT, 0.5 * (1 - span(k, K.ko, K.ko + 0.25)));
  r.rect(0, 0, r.w, 16, T.frame, 0.25);
  const lk = Math.max(0, hp[0]) * refill;
  const rk = Math.max(0, hp[1]) * refill;
  rbar(r, 4, 4, 50, 5, lk, lk < 0.35 ? T.hpLow : T.hp, T.frame, { k: trail[0] * refill, c: T.lost });
  bar(r, 74, 4, 50, 5, rk, rk < 0.35 ? T.hpLow : T.hp, T.frame, { k: trail[1] * refill, c: T.lost });
  panel(r, 57, 2, 14, 10, T.frame, T.hp, 0.95);
  const clock = 1 - span(k, 0, K.ko);
  for (let q = 0; q < 8; q++) r.set(64 + Math.cos((q / 8) * Math.PI * 2 - Math.PI / 2) * 3, 7 + Math.sin((q / 8) * Math.PI * 2 - Math.PI / 2) * 3, q < clock * 8 ? T.hp : mix(T.frame, T.hp, 0.3));
  for (let q = 0; q < 2; q++) {
    r.disc(47 - q * 5, 13, 1.5, q < n % 2 ? T.hp : T.frame);
    r.disc(81 + q * 5, 13, 1.5, q < (n + 1) % 2 ? T.hp : T.frame);
  }
  bar(r, 4, 67, 30, 2, loop(k, 6), T.meter, T.frame);
  rbar(r, 94, 67, 30, 2, loop(k + 2, 7), T.meter, T.frame);
  if (k > K.round - 0.8) r.rect(0, 0, r.w, r.h, LIGHT, span(k, K.round - 0.8, K.round));
};

export const shooter: Paint = (f) => {
  const T = GAME_TONES.shooter;
  const K = PLAY.shooter;
  const { r, t } = f;
  const H = K.horizon;
  const n = Math.floor(t / K.wave);
  const k = t / K.wave - n;
  const aimAt = (m: number) => (hash(m * 13 + 1) - 0.5) * 1.4;
  const yaw = aimAt(n - 1) + (aimAt(n) - aimAt(n - 1)) * ease(span(k, 0.05, 0.38));
  const fire = k > K.fire && k < K.fire + 0.08;
  const kick = k > K.fire ? Math.max(0, 1 - (k - K.fire) * 8) : 0;
  const walk = t * 1.2;
  const bob = Math.sin(t * 5) * 0.8;
  const F = 60;
  const shift = yaw * F;
  for (let y = 0; y < r.h; y++) {
    const fl = y > H;
    const dy = fl ? y - H + 0.5 : H - y + 0.5;
    const z = 16 / dy;
    const zn = 16 / (dy + 1);
    const across = Math.floor(z * 0.7 + walk) !== Math.floor(zn * 0.7 + walk);
    const base = fl ? T.floor : T.ceiling;
    const fog = clamp01(1 - dy / 30);
    const line1 = mix(mix(T.floor, T.grid, 0.9 * (1 - fog * 0.6)), T.wall, fog * 0.5);
    const lamp = mix(mix(T.ceiling, T.lamp, 0.7 * (1 - fog)), T.wall, fog * 0.5);
    const line2 = mix(mix(T.ceiling, T.grid, 0.25 * (1 - fog)), T.wall, fog * 0.5);
    const plain = mix(base, T.wall, fog * 0.5);
    const lampRow = !fl && wrap(z * 0.7 + walk, 2) < 0.2;
    for (let x = 0; x < r.w; x++) {
      const u = ((x - 64 + shift) * z) / F;
      const u2 = ((x + 1 - 64 + shift) * z) / F;
      const side = Math.floor(u * 1.5) !== Math.floor(u2 * 1.5);
      let c = plain;
      if (fl && (across || side)) c = line1;
      if (lampRow && Math.abs(u) < 0.3) c = lamp;
      else if (!fl && (across || side)) c = line2;
      put(r, x, y, c);
    }
  }
  r.rect(0, H - 1, r.w, 2, mix(T.wall, T.grid, 0.4));
  for (let q = 0; q < 5; q++) {
    const pyaw = (hash(q * 5) - 0.5) * 3 + Math.sin(t * 0.3 + q) * 0.1;
    const sx = 64 + (pyaw - yaw) * F;
    const w = 3 + hash(q) * 3;
    if (sx < -10 || sx > r.w + 10) continue;
    r.rect(sx - w / 2, 4, w, H - 4 + 6, T.wall);
    r.rect(sx - w / 2, 4, 1, H + 2, mix(T.wall, T.grid, 0.35));
  }
  for (let j = -1; j <= 1; j++) {
    const m = n + j;
    const lk = t / K.wave - m;
    if (lk < -0.4 || lk > K.fire + 0.5) continue;
    const ty = 24 + hash(m * 7) * 10 + Math.sin(t * 2 + m) * 1.5;
    const sx = 64 + (aimAt(m) - yaw) * F + Math.sin(t * 1.7 + m) * 1.5;
    if (lk < K.fire) {
      const grow = ease(span(lk, -0.4, 0));
      const s = 4 + hash(m) * 2;
      oval(r, sx, ty, s * 1.6 * grow + 0.5, s * grow + 0.5, T.drone);
      r.rect(sx - s * 1.6 * grow, ty - 1, s * 3.2 * grow, 1, T.droneLit);
      r.disc(sx, ty, 1.2 * grow + 0.3, T.eye);
      r.rect(sx - s * 2.4 * grow, ty - 2, 2, 1, T.droneLit);
      r.rect(sx + s * 2.4 * grow - 2, ty - 2, 2, 1, T.droneLit);
      r.disc(sx, ty, 4, T.eye, 0.1 + 0.1 * wave(t, 0.3));
    } else burst(r, sx, ty, (lk - K.fire) / 0.5, m * 19, T.blast, T.eye, 16, 12, 0.3);
  }
  const gx = 2 * kick + bob;
  const gy = 3 * kick + Math.abs(bob);
  const tip: [number, number] = [80 + gx, 50 + gy];
  if (fire) {
    line(r, tip[0], tip[1], 64, 36, T.tracer);
    line(r, tip[0] + 1, tip[1], 65, 36, T.blast, 0.6);
    r.disc(tip[0], tip[1], 4, T.blast);
    r.disc(tip[0], tip[1], 2, LIGHT);
  }
  tri(r, 79 + gx, 49 + gy, 106 + gx, 55 + gy, 122 + gx, 72, T.gun);
  tri(r, 79 + gx, 49 + gy, 122 + gx, 72, 92 + gx, 72, T.gun);
  line(r, 79 + gx, 49 + gy, 106 + gx, 55 + gy, T.gunLit);
  tri(r, 95 + gx, 60 + gy, 112 + gx, 63 + gy, 104 + gx, 72, T.gunDark);
  line(r, 84 + gx, 54 + gy, 104 + gx, 59 + gy, T.glow);
  line(r, 85 + gx, 55 + gy, 104 + gx, 60 + gy, T.glow, 0.5);
  r.rect(77 + gx, 48 + gy, 4, 3, T.gunDark);
  const spread = kick * 3;
  const cc = T.cross;
  r.rect(64 - 5 - spread, 36, 3, 1, cc);
  r.rect(64 + 3 + spread, 36, 3, 1, cc);
  r.rect(64, 36 - 5 - spread, 1, 3, cc);
  r.rect(64, 36 + 3 + spread, 1, 3, cc);
  r.set(64, 36, T.eye);
  if (k > K.fire && k < K.fire + 0.2)
    for (const [dx, dy] of [
      [-1, -1],
      [1, -1],
      [-1, 1],
      [1, 1],
    ]) {
      r.set(64 + dx * 3, 36 + dy * 3, LIGHT);
      r.set(64 + dx * 4, 36 + dy * 4, LIGHT);
    }
  bar(r, 4, 64, 30, 3, 0.72 + 0.1 * wave(t, 13), T.hp, BLACK);
  bar(r, 4, 69, 22, 1, 0.5 + 0.3 * wave(t, 7), T.shield, BLACK);
  const shots = n % (K.ammo + 2);
  const left = shots >= K.ammo ? Math.round(span(shots + k, K.ammo, K.ammo + 2) * K.ammo) : K.ammo - shots - (k > K.fire ? 1 : 0);
  for (let q = 0; q < K.ammo; q++) r.rect(126 - q * 3, 66, 2, 5, q < left ? T.ammo : mix(BLACK, T.ammo, 0.25));
  ring(r, 10, 10, 7, T.grid, 0.6);
  r.set(10, 10, LIGHT);
  for (let j = 0; j <= 1; j++) {
    const a = aimAt(n + j) - yaw;
    if (j === 0 && k > K.fire) continue;
    r.rect(10 + Math.sin(a) * 5, 10 - Math.cos(a) * 4, 2, 2, T.eye);
  }
  vignette(r, 0.7);
};

export const survival: Paint = (f) => {
  const T = GAME_TONES.survival;
  const K = PLAY.survival;
  const { r, t } = f;
  const [fx, fy] = K.fire;
  still(r, "survival", (q) => {
    for (let y = 0; y < q.h; y++)
      for (let x = 0; x < q.w; x++) {
        const n = hash(Math.floor(x / 2) * 977 + Math.floor(y / 2) * 131);
        const d = Math.hypot(x - fx, (y - fy) * 1.4);
        let c: Rgb = n > 0.5 ? T.ground : T.groundB;
        if (d < 14 + n * 3) c = mix(T.dirt, c, d / 18);
        if (n > 0.95) c = T.tuft;
        put(q, x, y, c);
      }
    for (const [x, y, s] of TREES) {
      q.rect(x - 1, y + s * 0.4, 3, 5, T.trunk);
      q.disc(x, y, s, T.tree);
      q.disc(x - s * 0.3, y - s * 0.3, s * 0.55, T.treeLit);
    }
  });
  const chopX = 90;
  const chopY = 40;
  const swing = loop(t, K.swing);
  const hitNow = swing > 0.55 && swing < 0.7;
  r.rect(chopX - 1, chopY - 4, 3, 8, T.trunk);
  r.disc(chopX + (hitNow ? 1 : 0), chopY - 8, 7, T.tree);
  r.disc(chopX - 2 + (hitNow ? 1 : 0), chopY - 10, 4, T.treeLit);
  const pile = Math.floor(loop(t, K.pile) * 6);
  for (let q = 0; q < pile; q++) {
    const lx = 42 + (q % 3) * 3 - Math.floor(q / 3) * 1.5;
    const ly = 50 - Math.floor(q / 3) * 2;
    r.rect(lx, ly, 6, 2, T.log);
    r.rect(lx + 5, ly, 1, 2, T.logEnd);
  }
  for (let q = 0; q < 10; q++) {
    const a = (q / 10) * Math.PI * 2;
    r.rect(fx + Math.cos(a) * 6 - 1, fy + Math.sin(a) * 3.5, 3, 2, T.stone);
  }
  line(r, fx - 4, fy + 2, fx + 4, fy - 1, T.log);
  line(r, fx - 4, fy - 1, fx + 4, fy + 2, T.log);
  const px = 80;
  const py = 38;
  shadow(r, px + 2, py + 7, 3, 1);
  r.rect(px, py, 4, 3, T.skin);
  r.rect(px, py - 1, 4, 1, T.trunk);
  r.rect(px - 1, py + 3, 6, 4, T.shirt);
  r.rect(px, py + 7, 1, 2, T.trunk);
  r.rect(px + 3, py + 7, 1, 2, T.trunk);
  const a = swing < 0.55 ? -1.6 + ease(span(swing, 0, 0.55)) * -0.6 : -2.2 + ease(span(swing, 0.55, 0.7)) * 2.6;
  const ax = px + 5 + Math.cos(a) * 5;
  const ay = py + 4 + Math.sin(a) * 5;
  line(r, px + 4, py + 4, ax, ay, T.trunk);
  r.rect(ax - 1, ay - 1, 3, 2, T.axe);
  const flick = 0.85 + 0.15 * Math.sin(t * 17) * Math.sin(t * 7.3);
  const glow = field("survival", r.w, r.h, (x, y) => 1 / (1 + ((x - fx) ** 2 + ((y - fy) * 1.3) ** 2) / 520));
  lit(r, (p) => 0.3 + 1.6 * flick * glow[p], T.firelight);
  for (let q = 0; q < 6; q++) {
    const h = 5 + hash(Math.floor(t * 12) * 7 + q) * 6;
    const x = fx - 4 + q * 1.6;
    tri(r, x - 1.5, fy, x + 1.5, fy, x, fy - h, q % 2 ? T.fire : T.ember);
  }
  for (let q = 0; q < 3; q++) {
    const h = 3 + hash(Math.floor(t * 12) * 3 + q) * 4;
    tri(r, fx - 2 + q * 1.8, fy, fx + q * 1.8, fy, fx - 1 + q * 1.8, fy - h, T.fireHot);
  }
  for (let q = 0; q < 8; q++) {
    const e = loop(t * 0.6 + q / 8, 1);
    r.set(fx + Math.sin(q * 3 + t * 2) * 4 * e, fy - 8 - e * 22, T.ember, 1 - e);
  }
  if (hitNow) for (let q = 0; q < 4; q++) r.set(chopX - 2 - q, chopY - 1 - (q % 2) * 2 - span(swing, 0.55, 0.7) * 3, T.logEnd);
  for (const [ex, ey, ph] of [
    [6, 28, 0],
    [120, 40, 2.1],
    [44, 68, 4.4],
  ]) {
    if (loop(t + ph, 5) < 0.85 && loop(t * 3 + ph, 4) > 0.06) {
      r.set(ex, ey, T.eye);
      r.set(ex + 3, ey, T.eye);
    }
  }
  r.disc(118, 7, 4, T.moon);
  r.disc(120, 6, 3.5, mix(T.ground, BLACK, 0.7));
  const stats: [Rgb, number][] = [
    [T.hp, 0.8 + 0.1 * wave(t, 17)],
    [T.food, 0.75 - loop(t, 40) * 0.4],
    [T.warm, 0.6 + 0.3 * flick],
  ];
  stats.forEach(([c, k], i) => {
    r.rect(3, 3 + i * 5, 3, 3, c);
    bar(r, 8, 4 + i * 5, 24, 1, k, c, BLACK);
  });
  for (let q = 0; q < 6; q++) {
    const x = 37 + q * 9;
    panel(r, x, 62, 9, 9, T.slot, q === 0 ? LIGHT : T.slotEdge, 0.9);
    const ix = x + 2;
    if (q === 0) {
      line(r, ix, 68, ix + 4, 64, T.trunk);
      r.rect(ix + 3, 64, 2, 2, T.axe);
    }
    if (q === 1) r.rect(ix, 65, 5, 2, T.log);
    if (q === 2) r.disc(ix + 2.5, 66, 2, T.stone);
    if (q === 3) {
      r.set(ix + 1, 65, T.hp);
      r.set(ix + 3, 66, T.hp);
      r.set(ix + 2, 67, T.hp);
    }
    if (q === 4) {
      r.rect(ix + 2, 65, 1, 4, T.trunk);
      r.rect(ix + 1, 64, 3, 1, T.fire);
    }
  }
};

export const horror: Paint = (f) => {
  const T = GAME_TONES.horror;
  const K = PLAY.horror;
  const { r, t } = f;
  const vx = 64 + Math.sin(t * 0.5) * 3;
  const vy = 32 + Math.sin(t * 2.4) * 0.8;
  const F = K.focal;
  const walk = t * K.walk;
  const scare = loop(t, K.scare);
  const bx = 64 + Math.sin(t * 0.7) * 16 + Math.sin(t * 1.9) * 3;
  const by = 34 + Math.sin(t * 1.1) * 5;
  const dead = (scare > 0.68 && scare < 0.71) || (loop(t, 3.7) < 0.04 && hash(Math.floor(t / 3.7)) > 0.5);
  const flick = (dead ? 0.05 : 0.9 + 0.1 * Math.sin(t * 31)) * 2.6;
  const lampOn = Math.sin(t * 23) > 0.6;
  const stainWall = mix(T.wall, T.stain, 0.5);
  const stainDark = mix(T.wallDark, T.stain, 0.5);
  const tr = T.beam[0] / 255;
  const tg = T.beam[1] / 255;
  const tb = T.beam[2] / 255;
  for (let y = 0; y < r.h; y++) {
    const dy = y + 0.5 - vy;
    const zf = Math.abs(dy) > 0.01 ? (0.75 * F) / Math.abs(dy) : 1e9;
    const ly = (y - by) * 1.1;
    for (let x = 0; x < r.w; x++) {
      const dx = x + 0.5 - vx;
      const zw = Math.abs(dx) > 0.01 ? F / Math.abs(dx) : 1e9;
      let z = zw < zf ? zw : zf;
      let c: Rgb;
      if (z > K.far) {
        z = K.far;
        const u = (dx * z) / F;
        const h = (dy * z) / F;
        c = Math.abs(u) < 0.35 && h > -0.4 ? T.doorDark : T.wallDark;
      } else if (zw < zf) {
        const s = z + walk;
        const h = (dy * z) / F;
        const local = wrap(s, 4);
        const door = local > 1.4 && local < 2.3 && h > -0.45;
        const low = h > 0.22;
        c = low ? T.wallDark : T.wall;
        if (door) c = local < 1.48 || local > 2.22 ? T.frame : T.door;
        else if (hash(Math.floor(s * 6) * 31 + Math.floor(h * 8) + (dx < 0 ? 7 : 0)) > 0.9) c = low ? stainDark : stainWall;
      } else {
        const u = (dx * z) / F;
        const s = z + walk;
        if (dy > 0) c = (Math.floor(u * 2.5) + Math.floor(s * 2.5)) % 2 ? T.floor : T.floorB;
        else c = Math.abs(u) < 0.25 && wrap(s, 4) < 0.5 ? (wrap(s + 2, 8) < 4 && lampOn ? T.beam : T.wallDark) : T.ceiling;
      }
      const d = Math.sqrt((x - bx) * (x - bx) + ly * ly);
      const c1 = d < 30 ? (1 - d / 30) ** 1.2 : 0;
      const c2 = d < 48 ? (1 - d / 48) * 0.25 : 0;
      const k = 0.07 + ((c1 + c2) * flick) / (1 + z * 0.2);
      putRgb(r, x, y, c[0] * k * tr, c[1] * k * tg, c[2] * k * tb);
    }
  }
  if (scare > 0.6 && scare < 0.68) {
    const s = F / 9;
    const fx2 = vx + 0.2 * s;
    const top = vy - 0.45 * s;
    r.disc(fx2, top, 0.12 * s + 0.4, T.figure);
    r.rect(fx2 - 0.15 * s, top + 0.12 * s, 0.3 * s, 0.9 * s, T.figure);
    r.rect(fx2 - 0.22 * s, top + 0.2 * s, 0.07 * s + 0.6, 0.5 * s, T.figure);
    r.rect(fx2 + 0.15 * s, top + 0.2 * s, 0.07 * s + 0.6, 0.5 * s, T.figure);
  }
  const sign = F / K.far;
  r.rect(vx - 0.18 * sign, vy - 0.62 * sign, 0.36 * sign, 0.1 * sign + 0.6, T.exit, 0.55);
  r.rect(vx - 0.3 * sign, vy - 0.7 * sign, 0.6 * sign, 0.26 * sign, T.exit, 0.08);
  vignette(r, 1.3, T.figure);
  const beat = Math.max(0, Math.sin(t * Math.PI * 2.4)) ** 10;
  if (beat > 0.02) vignette(r, 0.9, T.pulse, beat * 0.5);
  const seed = Math.floor(t * 12) * 9973;
  for (let q = 0; q < 260; q++) r.set(hash(seed + q) * r.w, hash(seed + q + 500) * r.h, LIGHT, 0.05);
  const charge = 1 - loop(t, 120);
  frame(r, 4, 64, 14, 6, mix(LIGHT, BLACK, 0.5));
  r.rect(18, 66, 1, 2, mix(LIGHT, BLACK, 0.5));
  const cells = Math.ceil(charge * 4);
  segments(r, 6, 66, 4, cells === 1 && loop(t, 0.8) < 0.4 ? 0 : cells, cells <= 1 ? T.batteryLow : T.battery, BLACK, 2, 2, 1);
};

export const rhythm: Paint = (f) => {
  const T = GAME_TONES.rhythm;
  const K = PLAY.rhythm;
  const { r, t } = f;
  const beat = 60 / K.bpm;
  const pulse = 1 - loop(t, beat);
  sky(r, T.backTop, T.backLow);
  for (let q = 0; q < 4; q++) {
    const a = Math.sin(t * 0.6 + q * 1.7) * 0.5;
    const ox = 10 + q * 36;
    for (let y = 0; y < r.h; y++) r.rect(ox + a * y - y * 0.25, y, 1 + y * 0.5, 1, q % 2 ? T.beam : T.beamB, 0.05 + 0.05 * pulse);
  }
  for (let q = 0; q < 24; q++) {
    const h = 3 + Math.abs(Math.sin(t * (3 + (q % 5)) + q)) * 8 * (0.6 + 0.4 * pulse);
    r.rect(4 + q * 5 + (q >= 12 ? 8 : 0), 14 - h, 3, h, mix(T.eq, T.beam, h / 12), 0.7);
  }
  const top = K.top;
  const hit = K.hit;
  const half = (y: number) => 3 + ((y - top) / (hit - top)) * 30;
  for (let y = top; y < r.h; y++) {
    const w = half(y);
    r.rect(64 - w, y, w * 2, 1, T.lane);
    for (const l of [-1, -0.5, 0, 0.5, 1]) r.set(64 + l * w, y, Math.abs(l) === 1 ? T.beam : T.laneLine, Math.abs(l) === 1 ? 0.9 : 0.6);
  }
  const yOf = (dt: number) => top + (hit - top) / (1 + dt * 1.6);
  const first = Math.floor(t / beat);
  for (let b = first; b < first + 12; b++) {
    const y = yOf(b * beat - t);
    if (y >= top && y <= hit) r.rect(64 - half(y), y, half(y) * 2, 1, T.beat, 0.8);
  }
  const lit = [0, 0, 0, 0];
  const slot = beat / 2;
  const from = Math.floor(t / slot) - 4;
  for (let b = from; b < from + 4 + K.lead / slot; b++) {
    const tb = b * slot;
    const h = hash(b * 31 + 7) * (b % 2 === 0 ? 1 : 0.7);
    if (h < 0.35) continue;
    const lanes = h > 0.85 ? [Math.floor(hash(b) * 4), (Math.floor(hash(b) * 4) + 2) % 4] : [Math.floor(hash(b + 99) * 4)];
    const dt = tb - t;
    if (dt < -0.08 || dt > K.lead) continue;
    const sustain = hash(b * 3) > 0.85 ? beat * 1.5 : 0;
    for (const lane of lanes) {
      const c = T.notes[lane];
      if (Math.abs(dt) < 0.08) lit[lane] = 1;
      if (sustain > 0) {
        const y0 = yOf(Math.max(0, dt));
        const y1 = yOf(dt + sustain);
        for (let y = Math.floor(y1); y < y0; y++) {
          const w = half(y);
          r.rect(64 + (-1 + lane * 0.5 + 0.22) * w, y, Math.max(1, w * 0.06), 1, c, 0.8);
        }
        if (dt < 0 && dt > -sustain) lit[lane] = 1;
      }
      if (dt < -0.04) continue;
      const y = yOf(dt);
      const w = half(y);
      const x0 = 64 + (-1 + lane * 0.5 + 0.06) * w;
      const nw = w * 0.38;
      const nh = Math.max(1, Math.round(((y - top) / (hit - top)) * 3.5));
      r.rect(x0, y - nh, nw, nh, c);
      r.rect(x0, y - nh, nw, 1, mix(c, LIGHT, 0.6));
      r.rect(x0, y, nw, 1, mix(c, BLACK, 0.4));
    }
  }
  for (let lane = 0; lane < 4; lane++) {
    const c = T.notes[lane];
    const x = 64 + (-1 + lane * 0.5 + 0.25) * half(hit);
    const on = lit[lane] > 0;
    oval(r, x, hit + 1, 6, 2.6, mix(c, BLACK, 0.55));
    ring(r, x, hit + 1, 5, c, 1);
    if (on) {
      oval(r, x, hit + 1, 5, 2.2, mix(c, LIGHT, 0.5));
      for (let q = 0; q < 6; q++) r.rect(x - 2 + q * 0.8, hit - 3 - hash(Math.floor(t * 24) + q + lane * 9) * 9, 1, 3, mix(c, LIGHT, 0.4), 0.8);
      star(r, x, hit - 4, 2, LIGHT, 0.8);
    }
  }
  for (let x = 0; x < r.w; x += 4) {
    if (x > 30 && x < 98) continue;
    const jump = Math.round(Math.abs(Math.sin(t * Math.PI * 2 / beat / 2 + x)) * 2);
    r.disc(x + 2, 68 - jump, 2.5, T.crowd);
    r.rect(x, 70 - jump, 5, 4, T.crowd);
  }
  const streak = Math.floor(t / beat) % 32;
  segments(r, 8, 58, 12, Math.ceil(streak / 32 * 12) + 1, T.meter, T.meterOff, 6, 3, 1, true);
  const mult = 1 + Math.floor(streak / 8);
  for (let q = 0; q < 4; q++) {
    const a0 = (q / 4) * Math.PI * 2 - Math.PI / 2;
    for (let s = 0; s < 6; s++) r.set(116 + Math.cos(a0 + s * 0.22) * 6, 50 + Math.sin(a0 + s * 0.22) * 6, q < mult ? T.notes[q] : T.meterOff);
  }
  r.disc(116, 50, 3, mix(T.notes[mult - 1], LIGHT, pulse * 0.5));
};

const ALIENS = [
  [
    ["#...#", ".###.", "##.##", ".#.#."],
    [".#.#.", "#####", "##.##", "#...#"],
  ],
  [
    [".###.", "#.#.#", "#####", "#...#"],
    [".###.", "#.#.#", "#####", ".#.#."],
  ],
  [
    ["#.#.#", ".###.", "##.##", "#...#"],
    ["..#..", ".###.", "##.##", ".#.#."],
  ],
];

export const retro_arcade: Paint = (f) => {
  const T = GAME_TONES.retro;
  const K = PLAY.retro;
  const { r, t } = f;
  const px = (x: number, y: number, c: Rgb, a = 1) => r.rect(Math.round(x) * 2, Math.round(y) * 2, 2, 2, c, a);
  const sp = (x: number, y: number, rows: readonly string[], c: Rgb) => rows.forEach((row, j) => [...row].forEach((ch, i) => ch === "#" && px(x + i, y + j, c)));
  r.clear(T.space);
  for (let q = 0; q < 34; q++) {
    const y = wrap(hash(q) * 36 + t * (3 + hash(q + 5) * 8), 36);
    px(hash(q + 9) * 64, y, T.star, 0.3 + hash(q + 2) * 0.6);
  }
  const w = Math.floor(t / K.wave);
  const k = t - w * K.wave;
  const n = 18;
  const killAt = (i: number) => K.start + i * K.shot;
  const order = (i: number) => (i * 7 + w * 5) % n;
  const intro = k > K.start + n * K.shot + 0.6 ? span(k, K.start + n * K.shot + 0.6, K.wave) : 0;
  const sway = Math.sin(t * 0.8) * 6;
  const at = (i: number): [number, number] => [12 + (i % 6) * 7 + sway, 5 + Math.floor(i / 6) * 5];
  let target = -1;
  for (let s = 0; s < n; s++)
    if (k < killAt(s) + 0.02) {
      target = order(s);
      break;
    }
  const shipX = (() => {
    if (target < 0) return 30;
    const s = [...Array(n).keys()].find((q) => order(q) === target)!;
    const prev = s > 0 ? at(order(s - 1))[0] : 30;
    return prev + (at(target)[0] - prev) * ease(span(k, killAt(s) - 0.75, killAt(s) - 0.45));
  })();
  for (let i = 0; i < n; i++) {
    const s = [...Array(n).keys()].find((q) => order(q) === i)!;
    const dieAt = killAt(s);
    let [x, y] = at(i);
    if (intro > 0) y -= (1 - ease(intro)) * 30;
    const dead = intro === 0 && k > dieAt;
    if (dead) {
      const d = k - dieAt;
      if (d < 0.35) for (let q = 0; q < 6; q++) px(x + 2 + Math.cos(q) * d * 10, y + 2 + Math.sin(q * 1.3) * d * 8, mix(LIGHT, T.boom, d / 0.35));
      continue;
    }
    const row = Math.floor(i / 6);
    sp(x, y, ALIENS[row][Math.floor(t * 2.5) % 2], T.aliens[row]);
  }
  const firing = [...Array(n).keys()].map((s) => killAt(s) - k).find((d) => d > 0 && d < 0.32);
  if (firing !== undefined && intro === 0) {
    const ty = at(target)[1] + 4;
    const y = ty + (31 - ty) * (firing / 0.32);
    px(shipX + 2, y, T.shot);
    px(shipX + 2, y + 1, T.shot, 0.6);
  }
  for (let q = 0; q < 2; q++) {
    const d = loop(t * 0.7 + q * 0.5, 1);
    px(14 + q * 24 + Math.sin(q * 5 + Math.floor(t * 0.7)) * 8, 12 + d * 24, T.boom);
  }
  sp(shipX, 31, ["..#..", ".###.", "##.##", "#.#.#"], T.ship);
  px(shipX + 2, 31, T.shipLit);
  if (loop(t, 0.15) < 0.5) px(shipX + 2, 35, T.flame);
  scanlines(r, 0.35);
  vignette(r, 0.8);
  const kills = [...Array(n).keys()].filter((s) => intro === 0 && k > killAt(s)).length;
  for (let q = 0; q < 20; q++) px(1 + q, 1, q < kills ? T.hud : mix(T.space, T.hud, 0.3));
  for (let q = 0; q < 12; q++) px(51 + q, 1, T.hudB, 0.8);
  for (let q = 0; q < 3; q++) sp(1 + q * 6, 33, ["..#..", ".###.", "#####"], mix(T.ship, T.space, 0.3));
};

export const PLAYERS: Record<string, Paint> = { sports, fighting, shooter, survival, horror, rhythm, retro_arcade };
