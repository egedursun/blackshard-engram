import { BRAND, BOWL_TONES } from "../../../scene/theme";
import { text, textWidth } from "../../../tv/font";
import type { Raster, Rgb } from "../../../tv/raster";
import type { Score } from "./plan";

export const SCORE_SCREEN = {
  bg: "#0b0a14",
  panel: "#16142a",
  edge: "#2a2840",
  dim: "#3a3756",
  white: BOWL_TONES.pin,
  owner: BRAND.cyan,
  engram: BRAND.pink,
  rows: [7, 30] as [number, number],
  rowH: 17,
  tab: 3,
  cells: 6,
  cell: 7,
  tenth: 9,
  cellX: 9,
  totalX: 124,
  totalScale: 2,
  pins: { x: 64, y: 50, step: 7, size: 4, row: 5 },
};

const S = SCORE_SCREEN;

export type ScoreView = { score: Score; standing: boolean[]; turn: "owner" | "engram" | null; frame: number };

function rgb(hex: string): Rgb {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function mixed(a: string, b: string, k: number): Rgb {
  const x = rgb(a);
  const y = rgb(b);
  return [x[0] + (y[0] - x[0]) * k, x[1] + (y[1] - x[1]) * k, x[2] + (y[2] - x[2]) * k];
}

export type Mark = "strike" | "spare" | "open" | "none";

export function markOf(frame: number[] | undefined, tenth: boolean): Mark {
  if (!frame || frame.length === 0) return "none";
  if (frame[0] === 10) return "strike";
  if (frame.length >= 2 && frame[0] + frame[1] === 10) return "spare";
  if (!tenth && frame.length < 2) return "none";
  return "open";
}

function cellX(i: number): number {
  return S.cellX + i * S.cell;
}

function row(r: Raster, y: number, frames: number[][], total: number, tone: string, active: boolean, current: number): void {
  r.rect(2, y - 1, r.w - 4, S.rowH + 2, rgb(active ? S.edge : S.panel));
  r.rect(3, y, S.tab, S.rowH, rgb(tone));
  for (let i = 0; i < 10; i++) {
    const w = i === 9 ? S.tenth : S.cells;
    const x = cellX(i);
    const f = frames[i];
    const m = markOf(f, i === 9);
    const partial = !!f && f.length > 0 && m === "none";
    const top = y + 2;
    const h = S.rowH - 4;
    r.rect(x, top, w, h, rgb(S.dim));
    if (m === "strike") r.rect(x, top, w, h, rgb(tone));
    else if (m === "spare") {
      r.rect(x, top, w, h, mixed(tone, S.bg, 0.55));
      for (let k = 0; k < h; k++) r.rect(x + Math.round((k / h) * (w - 1)), top + h - 1 - k, 1, 1, rgb(tone));
      r.rect(x, top + h - 2, w, 2, rgb(tone));
    } else if (m === "open" || partial) {
      const sum = (f ?? []).slice(0, 2).reduce((a, b) => a + b, 0);
      const fill = Math.max(1, Math.round((Math.min(9, sum) / 10) * h));
      r.rect(x, top + h - fill, w, fill, mixed(tone, S.bg, partial ? 0.6 : 0.35));
    }
    if (active && i === current) {
      r.rect(x - 1, top - 1, w + 2, 1, rgb(S.white));
      r.rect(x - 1, top + h, w + 2, 1, rgb(S.white));
      r.rect(x - 1, top - 1, 1, h + 2, rgb(S.white));
      r.rect(x + w, top - 1, 1, h + 2, rgb(S.white));
    }
  }
  const digits = String(total);
  const tw = textWidth(digits, S.totalScale);
  text(r, S.totalX - tw, y + 4, digits, rgb(active ? S.white : tone), S.totalScale);
}

export function pinDots(): [number, number][] {
  const P = S.pins;
  const at: [number, number][] = [
    [0, 3],
    [-1, 2],
    [1, 2],
    [-2, 1],
    [0, 1],
    [2, 1],
    [-3, 0],
    [-1, 0],
    [1, 0],
    [3, 0],
  ];
  return at.map(([c, rw]) => [P.x + (c * P.step) / 2, P.y + rw * P.row]);
}

export function paintScore(r: Raster, v: ScoreView): void {
  r.clear(rgb(S.bg));
  const current = Math.max(0, Math.min(9, v.frame - 1));
  row(r, S.rows[0], v.score.owner.frames, v.score.owner.total, S.owner, v.turn === "owner", current);
  row(r, S.rows[1], v.score.engram.frames, v.score.engram.total, S.engram, v.turn === "engram", current);
  const P = S.pins;
  pinDots().forEach(([x, y], k) => {
    const up = v.standing[k];
    const x0 = Math.round(x - P.size / 2);
    const y0 = Math.round(y - P.size / 2);
    if (up) r.rect(x0, y0, P.size, P.size, rgb(S.white));
    else {
      r.rect(x0, y0, P.size, 1, rgb(S.dim));
      r.rect(x0, y0 + P.size - 1, P.size, 1, rgb(S.dim));
      r.rect(x0, y0, 1, P.size, rgb(S.dim));
      r.rect(x0 + P.size - 1, y0, 1, P.size, rgb(S.dim));
    }
  });
}

export function scoreKey(v: ScoreView): string {
  return JSON.stringify([v.score.owner.frames, v.score.owner.total, v.score.engram.frames, v.score.engram.total, v.standing, v.turn, v.frame]);
}
