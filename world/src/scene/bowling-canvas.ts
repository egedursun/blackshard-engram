import { outline } from "./outline-canvas";
import { BOWL_TONES } from "./theme";

export type LaneSection = { from: number; to: number; base: string; px: number };

export type LaneMarks = {
  boards: number;
  arrows: readonly (readonly [number, number])[];
  guideDots: { at: number; boards: readonly number[] };
  approachDots: { at: readonly number[]; boards: readonly number[] };
  range: { from: number; to: number; boards: readonly number[] };
};

export type LaneInk = { px: number; seam: number; grain: readonly [number, number]; shade: number; blue: number };

export type SwirlSpec = { w: number; h: number; bands: number; swirl: readonly [number, number] };

function hash(i: number): number {
  const x = Math.sin(i * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

function rgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function laneCanvas(s: LaneSection, lane: LaneMarks, ink: LaneInk): HTMLCanvasElement {
  const P = ink.px;
  const W = lane.boards * P;
  const H = s.px;
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const g = c.getContext("2d");
  if (!g) return c;
  const base = rgb(s.base);
  const len = s.to - s.from;
  const y = (d: number) => ((s.to - d) / len) * H;
  const x = (b: number) => (lane.boards - b + 0.5) * P;
  for (let b = 0; b < lane.boards; b++) {
    const v = hash(b + s.from * 7);
    const d = Math.round((v - 0.5) * ink.shade);
    g.globalAlpha = 1;
    g.fillStyle = `rgb(${base[0] + d},${base[1] + d},${base[2] + Math.round(d * ink.blue)})`;
    g.fillRect(b * P, 0, P, H);
    g.fillStyle = BOWL_TONES.grain;
    for (let k = 0; k < 7; k++) {
      const yy = ((v * 997 + k * 173) % 1) * H;
      g.globalAlpha = ink.grain[0] + ink.grain[1] * ((k * v) % 1);
      g.fillRect(b * P + 2 + ((k * 3) % (P - 4)), yy, 1, H * 0.12);
    }
    const joint = (hash(b * 3.1 + s.from) * H) | 0;
    g.globalAlpha = ink.seam;
    g.fillStyle = BOWL_TONES.seam;
    g.fillRect(b * P, joint, P, 1);
    g.fillRect(b * P, 0, 1, H);
  }
  g.globalAlpha = 1;
  g.fillStyle = BOWL_TONES.ink;
  const pxPerM = H / len;
  for (const [b, d] of lane.arrows) {
    if (d < s.from || d > s.to) continue;
    const cx = (lane.boards - b) * P + P / 2;
    g.beginPath();
    g.moveTo(cx - P * 0.85, y(d - 0.08));
    g.lineTo(cx + P * 0.85, y(d - 0.08));
    g.lineTo(cx, y(d + 0.08));
    g.closePath();
    g.fill();
  }
  const dot = (b: number, d: number, r: number) => {
    if (d < s.from || d > s.to) return;
    g.beginPath();
    outline(g, x(b), y(d), Math.max(1.2, r * pxPerM));
    g.fill();
  };
  for (const b of lane.guideDots.boards) dot(b, lane.guideDots.at, 0.01);
  for (const d of lane.approachDots.at) for (const b of lane.approachDots.boards) dot(b, d, 0.014);
  for (const b of lane.range.boards) {
    if (lane.range.to < s.from || lane.range.from > s.to) continue;
    const cx = (lane.boards - b) * P + P / 2;
    g.fillRect(cx - 1, y(Math.min(s.to, lane.range.to)), 2, (Math.min(s.to, lane.range.to) - Math.max(s.from, lane.range.from)) * pxPerM);
  }
  if (s.from <= 0 && s.to >= 0) {
    g.fillStyle = BOWL_TONES.foul;
    g.fillRect(0, y(0.006), W, Math.max(2, 0.012 * pxPerM));
  }
  return c;
}

export function swirlCanvas(tint: string, spec: SwirlSpec): HTMLCanvasElement {
  const { w, h } = spec;
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const g = c.getContext("2d");
  if (!g) return c;
  g.fillStyle = tint;
  g.fillRect(0, 0, w, h);
  for (let i = 0; i < spec.bands; i++) {
    const light = i % 2 === 1;
    g.globalAlpha = light ? spec.swirl[0] : spec.swirl[1];
    g.strokeStyle = light ? BOWL_TONES.swirlLight : BOWL_TONES.swirlDark;
    g.lineWidth = 8 + (i % 3) * 6;
    g.beginPath();
    for (let x = 0; x <= w; x += 8) {
      const yy = h / 2 + (i - 4) * 22 + Math.sin((x / w) * Math.PI * 2 + i * 0.7) * 34 + Math.sin((x / w) * Math.PI * 4 + i) * 10;
      if (x === 0) g.moveTo(x, yy);
      else g.lineTo(x, yy);
    }
    g.stroke();
  }
  g.globalAlpha = 1;
  return c;
}
