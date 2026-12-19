import { locale, t } from "@/i18n";
import type { BrainStats } from "@/lib/api";
import { formatInteger, formatMonthYear } from "@/lib/format";

import { BRAIN_META, CAT_COLORS, CAT_UNITS, REGION_POINTS, REGIONS, TOTAL_POINTS } from "./catalog";
import { loadBrain } from "./data";
import { createBrain } from "./engine";
import { percentLabel, type BrainFill, type RegionState } from "./fill";

export interface CardPerson {
  id: string;
  name: string;
  since: number;
  photo: ImageBitmap | null;
  crop: { x: number; y: number; width: number; height: number } | null;
}

const W = 1080;
const H = 1350;
const M = 64;
const SHOT = 720;
const SHEET_H = 432;

const BG = "#06060a";
const SHEET = "#05050a";
const INK = "#f5f4fb";
const MUTED = "#a9a8be";
const DIM = "#6f6e86";
const HAIR = "rgba(255, 255, 255, 0.07)";
const BRAND = ["#a78bfa", "#67e8f9", "#f9a8d4"];

type ViewKey = "front" | "back" | "left" | "right" | "top" | "bottom";

const VIEWS: { key: ViewKey; x: number; y: number }[] = [
  { key: "front", x: 0, y: Math.PI },
  { key: "left", x: 0, y: Math.PI / 2 },
  { key: "top", x: Math.PI / 2, y: 0 },
  { key: "back", x: 0, y: 0 },
  { key: "right", x: 0, y: -Math.PI / 2 },
  { key: "bottom", x: -Math.PI / 2, y: Math.PI },
];

const QUESTION_TOTAL = REGIONS.filter((r) => r.group === "questions").reduce((s, r) => s + r.units, 0);

interface TextStyle {
  weight: number;
  size: number;
  color: string | CanvasGradient;
  align?: CanvasTextAlign;
  track?: number;
}

function family(): string {
  return getComputedStyle(document.documentElement).getPropertyValue("--font-sans").trim() || "system-ui, sans-serif";
}

function font(weight: number, size: number): string {
  return `${weight} ${size}px ${family()}`;
}

function measure(ctx: CanvasRenderingContext2D, value: string, style: Pick<TextStyle, "weight" | "size" | "track">): number {
  ctx.font = font(style.weight, style.size);
  ctx.letterSpacing = `${style.track ?? 0}px`;
  const width = ctx.measureText(value).width;
  ctx.letterSpacing = "0px";
  return width;
}

function text(ctx: CanvasRenderingContext2D, value: string, x: number, y: number, style: TextStyle): number {
  ctx.font = font(style.weight, style.size);
  ctx.fillStyle = style.color;
  ctx.textAlign = style.align ?? "left";
  ctx.letterSpacing = `${style.track ?? 0}px`;
  ctx.fillText(value, x, y);
  const width = ctx.measureText(value).width;
  ctx.letterSpacing = "0px";
  ctx.textAlign = "left";
  return width;
}

function brandGradient(ctx: CanvasRenderingContext2D, x: number, width: number): CanvasGradient {
  const g = ctx.createLinearGradient(x, 0, x + width, 0);
  g.addColorStop(0, BRAND[0]);
  g.addColorStop(0.4, BRAND[1]);
  g.addColorStop(0.8, BRAND[2]);
  g.addColorStop(1, BRAND[0]);
  return g;
}

function box(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

function rim(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number, strength = 1) {
  const g = ctx.createLinearGradient(x, y, x + w * 0.6, y + h);
  g.addColorStop(0, `rgba(255, 255, 255, ${0.22 * strength})`);
  g.addColorStop(0.38, `rgba(255, 255, 255, ${0.06 * strength})`);
  g.addColorStop(0.7, `rgba(255, 255, 255, ${0.05 * strength})`);
  g.addColorStop(1, `rgba(139, 108, 255, ${0.45 * strength})`);
  box(ctx, x + 0.75, y + 0.75, w - 1.5, h - 1.5, r);
  ctx.strokeStyle = g;
  ctx.lineWidth = 1.5;
  ctx.stroke();
}

function image(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(src));
    img.src = src;
  });
}

function trimmed(source: HTMLCanvasElement): HTMLCanvasElement {
  const { width, height } = source;
  const alpha = source.getContext("2d")!.getImageData(0, 0, width, height).data;
  let left = width, right = -1, top = height, bottom = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (alpha[(y * width + x) * 4 + 3] < 10) continue;
      if (x < left) left = x;
      if (x > right) right = x;
      if (y < top) top = y;
      if (y > bottom) bottom = y;
    }
  }
  if (right < left || bottom < top) return source;
  const out = document.createElement("canvas");
  out.width = right - left + 1;
  out.height = bottom - top + 1;
  out.getContext("2d")!.drawImage(source, left, top, out.width, out.height, 0, 0, out.width, out.height);
  return out;
}

async function shots(fill: BrainFill): Promise<HTMLCanvasElement[]> {
  const data = await loadBrain();
  const gl = document.createElement("canvas");
  const view = createBrain(gl, data, { contain: 1.02, tilt: 0, colors: CAT_COLORS, units: CAT_UNITS, nfShell: BRAIN_META.nfShell });
  if (!view) throw new Error("webgl");
  try {
    view.setActive(false);
    view.resize(SHOT, SHOT);
    view.setFill(fill.units, new Array(fill.units.length).fill(0), false);
    view.setOrb(0);
    return VIEWS.map((v) => {
      view.capture(v.x, v.y);
      const out = document.createElement("canvas");
      out.width = gl.width;
      out.height = gl.height;
      const ctx = out.getContext("2d")!;
      ctx.filter = "contrast(1.35) saturate(1.25)";
      ctx.drawImage(gl, 0, 0);
      return trimmed(out);
    });
  } finally {
    view.dispose();
  }
}

function backdrop(ctx: CanvasRenderingContext2D) {
  ctx.fillStyle = BG;
  ctx.fillRect(0, 0, W, H);
  const glows: [number, number, number, string][] = [
    [60, -80, 900, "rgba(91, 63, 214, 0.30)"],
    [1120, 120, 760, "rgba(34, 211, 238, 0.10)"],
    [540, 1480, 820, "rgba(244, 114, 182, 0.09)"],
  ];
  for (const [x, y, r, color] of glows) {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, color);
    g.addColorStop(1, "rgba(6, 6, 10, 0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
  }
  const stars: [number, number, number, number][] = [
    [118, 132, 1.2, 0.5], [402, 46, 1, 0.35], [868, 30, 1.4, 0.6], [1046, 128, 1, 0.4], [20, 690, 1, 0.3],
    [1062, 742, 1.2, 0.45], [212, 1330, 1, 0.35], [640, 1336, 1.3, 0.5], [606, 22, 1, 0.4], [300, 120, 0.9, 0.3],
  ];
  for (const [x, y, r, a] of stars) {
    ctx.fillStyle = `rgba(214, 206, 255, ${a})`;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
}

function masthead(ctx: CanvasRenderingContext2D, gem: HTMLImageElement | null, person: CardPerson) {
  const C = t.brain.share.card;
  const y = 84;
  const x = M;
  box(ctx, x, y - 22, 44, 44, 13);
  const halo = ctx.createRadialGradient(x + 22, y - 4, 0, x + 22, y - 4, 30);
  halo.addColorStop(0, "rgba(139, 108, 255, 0.42)");
  halo.addColorStop(1, "rgba(139, 108, 255, 0.03)");
  ctx.fillStyle = halo;
  ctx.fill();
  ctx.strokeStyle = "rgba(255, 255, 255, 0.12)";
  ctx.lineWidth = 1.25;
  ctx.stroke();
  if (gem) {
    const h = 26;
    const w = (gem.width / gem.height) * h;
    ctx.save();
    ctx.shadowColor = "rgba(139, 108, 255, 0.8)";
    ctx.shadowBlur = 14;
    ctx.drawImage(gem, x + 22 - w / 2, y - h / 2, w, h);
    ctx.restore();
  }
  const word = { weight: 720, size: 27, track: -0.4 };
  const nx = x + 58;
  ctx.textBaseline = "middle";
  text(ctx, "BlackShard", nx, y + 1, { ...word, color: brandGradient(ctx, nx, measure(ctx, "BlackShard", word)) });
  text(ctx, C.document, W - M, y - 11, { weight: 600, size: 17, color: MUTED, align: "right" });
  const code = `${person.id.slice(0, 4)}-${person.id.slice(4, 8)}`.toUpperCase();
  text(ctx, C.number(code), W - M, y + 14, { weight: 500, size: 15, color: DIM, align: "right", track: 0.6 });
  ctx.textBaseline = "alphabetic";
}

function portrait(ctx: CanvasRenderingContext2D, person: CardPerson, x: number, y: number, size: number) {
  ctx.save();
  ctx.shadowColor = "rgba(91, 63, 214, 0.55)";
  ctx.shadowBlur = 40;
  box(ctx, x, y, size, size, 30);
  ctx.fillStyle = "#151425";
  ctx.fill();
  ctx.restore();
  ctx.save();
  box(ctx, x, y, size, size, 30);
  ctx.clip();
  if (person.photo) {
    const { width: sw, height: sh } = person.photo;
    const crop = person.crop ?? { x: (1 - Math.min(sw, sh) / sw) / 2, y: 0, width: Math.min(sw, sh) / sw, height: Math.min(sw, sh) / sh };
    const side = Math.min(crop.width * sw, crop.height * sh);
    ctx.drawImage(person.photo, crop.x * sw, crop.y * sh, side, side, x, y, size, size);
  } else {
    const g = ctx.createLinearGradient(x, y, x + size, y + size);
    g.addColorStop(0, "#3b2f80");
    g.addColorStop(1, "#1c3d4a");
    ctx.fillStyle = g;
    ctx.fillRect(x, y, size, size);
    const initials = person.name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => Array.from(p)[0]!.toLocaleUpperCase(locale())).join("");
    ctx.textBaseline = "middle";
    text(ctx, initials, x + size / 2, y + size / 2 + 3, { weight: 700, size: 60, color: INK, align: "center", track: -1 });
    ctx.textBaseline = "alphabetic";
  }
  ctx.restore();
  rim(ctx, x, y, size, size, 30, 1.4);
}

function fitName(ctx: CanvasRenderingContext2D, name: string, room: number): number {
  for (let size = 58; size > 32; size -= 2) {
    if (measure(ctx, name, { weight: 740, size, track: -size * 0.025 }) <= room) return size;
  }
  return 32;
}

function ring(ctx: CanvasRenderingContext2D, fill: BrainFill, cx: number, cy: number, r: number) {
  const C = t.brain.share.card;
  const width = 13;
  ctx.lineCap = "butt";
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.strokeStyle = "rgba(255, 255, 255, 0.07)";
  ctx.lineWidth = width;
  ctx.stroke();
  let at = -Math.PI / 2;
  for (const state of fill.regions) {
    const share = (state.fraction * REGION_POINTS[state.region.key]) / TOTAL_POINTS;
    if (share <= 0) continue;
    const sweep = share * Math.PI * 2;
    ctx.save();
    ctx.shadowColor = state.region.color;
    ctx.shadowBlur = 12;
    ctx.beginPath();
    ctx.arc(cx, cy, r, at, at + sweep);
    ctx.strokeStyle = state.region.color;
    ctx.lineWidth = width;
    ctx.stroke();
    ctx.restore();
    at += sweep;
  }
  const g = ctx.createLinearGradient(cx, cy - 40, cx, cy + 20);
  g.addColorStop(0, "#ffffff");
  g.addColorStop(1, "#c9bfff");
  text(ctx, percentLabel(fill.overall), cx, cy + 10, { weight: 760, size: 46, color: g, align: "center", track: -1.5 });
  text(ctx, C.mind, cx, cy + 38, { weight: 500, size: 15, color: MUTED, align: "center" });
}

function identity(ctx: CanvasRenderingContext2D, fill: BrainFill, stats: BrainStats | null, person: CardPerson, top: number, when: Date): number {
  const C = t.brain.share.card;
  const size = 176;
  const px = M + 8;
  const py = top + 32;
  portrait(ctx, person, px, py, size);
  const x = px + size + 36;
  const ringR = 80;
  const ringX = W - M - 8 - ringR - 6;
  const nameSize = fitName(ctx, person.name, ringX - ringR - 36 - x);
  text(ctx, person.name, x, py + 8 + nameSize * 0.8, { weight: 740, size: nameSize, color: INK, track: -nameSize * 0.025 });
  const days = Math.max(1, Math.floor((when.getTime() - person.since) / 86_400_000) + 1);
  const fy = py + size - 44;
  let fx = x;
  const field = (label: string, value: string) => {
    text(ctx, label, fx, fy, { weight: 500, size: 15, color: DIM });
    const w = text(ctx, value, fx, fy + 30, { weight: 620, size: 21, color: INK });
    fx += Math.max(w, measure(ctx, label, { weight: 500, size: 15 })) + 40;
  };
  field(C.since, formatMonthYear(person.since));
  field(C.days, formatInteger(days));
  text(ctx, C.clones, fx, fy, { weight: 500, size: 15, color: DIM });
  const clones: [string, boolean, string][] = [
    [C.cloneNames.voice, Boolean(stats?.voice), REGIONS.find((r) => r.key === "voice")!.color],
    [C.cloneNames.face, Boolean(stats?.face), REGIONS.find((r) => r.key === "face")!.color],
    [C.cloneNames.body, Boolean(stats?.body), REGIONS.find((r) => r.key === "body")!.color],
  ];
  let cx = fx;
  for (const [label, ready, color] of clones) {
    ctx.beginPath();
    ctx.arc(cx + 5, fy + 23, 5, 0, Math.PI * 2);
    if (ready) {
      ctx.save();
      ctx.shadowColor = color;
      ctx.shadowBlur = 10;
      ctx.fillStyle = color;
      ctx.fill();
      ctx.restore();
    } else {
      ctx.strokeStyle = "rgba(255, 255, 255, 0.3)";
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
    const w = text(ctx, label, cx + 16, fy + 30, { weight: 560, size: 19, color: ready ? INK : DIM });
    cx += 16 + w + 18;
  }
  ring(ctx, fill, ringX, py + size / 2, ringR);
  return py + size + 32;
}

function sheet(ctx: CanvasRenderingContext2D, images: HTMLCanvasElement[], x: number, y: number, w: number, h: number) {
  const C = t.brain.share.card;
  box(ctx, x, y, w, h, 24);
  ctx.fillStyle = SHEET;
  ctx.fill();
  ctx.save();
  box(ctx, x, y, w, h, 24);
  ctx.clip();
  ctx.strokeStyle = "rgba(255, 255, 255, 0.026)";
  ctx.lineWidth = 1;
  for (let gx = x + 20; gx < x + w; gx += 20) {
    ctx.beginPath();
    ctx.moveTo(gx, y);
    ctx.lineTo(gx, y + h);
    ctx.stroke();
  }
  for (let gy = y + 20; gy < y + h; gy += 20) {
    ctx.beginPath();
    ctx.moveTo(x, gy);
    ctx.lineTo(x + w, gy);
    ctx.stroke();
  }
  const cw = w / 3;
  const ch = h / 2;
  ctx.strokeStyle = HAIR;
  ctx.lineWidth = 1.25;
  for (let i = 1; i < 3; i++) {
    ctx.beginPath();
    ctx.moveTo(x + i * cw, y);
    ctx.lineTo(x + i * cw, y + h);
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.moveTo(x, y + ch);
  ctx.lineTo(x + w, y + ch);
  ctx.stroke();
  VIEWS.forEach((v, i) => {
    const cx = x + (i % 3) * cw;
    const cy = y + Math.floor(i / 3) * ch;
    const glow = ctx.createRadialGradient(cx + cw / 2, cy + ch / 2, 0, cx + cw / 2, cy + ch / 2, ch * 0.66);
    glow.addColorStop(0, "rgba(72, 58, 170, 0.32)");
    glow.addColorStop(1, "rgba(5, 5, 10, 0)");
    ctx.fillStyle = glow;
    ctx.fillRect(cx, cy, cw, ch);
    const img = images[i];
    const room = { w: cw - 40, h: ch - 58 };
    const scale = Math.min(room.w / img.width, room.h / img.height);
    const iw = img.width * scale;
    const ih = img.height * scale;
    ctx.drawImage(img, cx + (cw - iw) / 2, cy + 16 + (room.h - ih) / 2, iw, ih);
    const tick = 9;
    ctx.strokeStyle = "rgba(255, 255, 255, 0.2)";
    ctx.lineWidth = 1.25;
    for (const [tx, ty, dx, dy] of [[cx + 14, cy + 14, 1, 1], [cx + cw - 14, cy + 14, -1, 1], [cx + 14, cy + ch - 14, 1, -1], [cx + cw - 14, cy + ch - 14, -1, -1]] as const) {
      ctx.beginPath();
      ctx.moveTo(tx + dx * tick, ty);
      ctx.lineTo(tx, ty);
      ctx.lineTo(tx, ty + dy * tick);
      ctx.stroke();
    }
    text(ctx, C.views[v.key], cx + cw / 2, cy + ch - 20, { weight: 560, size: 15, color: MUTED, align: "center" });
  });
  ctx.restore();
  rim(ctx, x, y, w, h, 24, 0.8);
}

function metrics(ctx: CanvasRenderingContext2D, stats: BrainStats | null, x: number, y: number, w: number) {
  const C = t.brain.share.card;
  const answered = Object.values(stats?.answered ?? {}).reduce((s, n) => s + n, 0);
  const items: [string, string][] = [
    [formatInteger(answered), C.metrics.answers(formatInteger(QUESTION_TOTAL))],
    [formatInteger(stats?.memories ?? 0), C.metrics.memories],
    [formatInteger((stats?.experienceWords ?? 0) + (stats?.writingWords ?? 0)), C.metrics.words],
    [formatInteger(stats?.people ?? 0), C.metrics.people],
    [formatInteger((stats?.photos ?? 0) + (stats?.videos ?? 0) + (stats?.audios ?? 0)), C.metrics.media],
  ];
  const cw = w / items.length;
  items.forEach(([value, label], i) => {
    const cx = x + i * cw;
    if (i > 0) {
      ctx.fillStyle = HAIR;
      ctx.fillRect(cx, y + 2, 1.25, 62);
    }
    const tx = cx + (i === 0 ? 0 : 22);
    text(ctx, value, tx, y + 34, { weight: 720, size: 34, color: INK, track: -0.8 });
    text(ctx, label, tx, y + 60, { weight: 500, size: 15, color: MUTED });
  });
}

function regions(ctx: CanvasRenderingContext2D, fill: BrainFill, x: number, y: number, w: number) {
  const C = t.brain.share.card;
  const columns: [string, RegionState[]][] = [
    [C.groups.life, fill.regions.filter((r) => r.region.group === "life")],
    [C.groups.questions, fill.regions.filter((r) => r.region.group === "questions")],
  ];
  const gap = 48;
  const cw = (w - gap) / 2;
  const row = 22;
  columns.forEach(([title, list], col) => {
    const cx = x + col * (cw + gap);
    text(ctx, title, cx, y, { weight: 620, size: 16, color: MUTED });
    list.forEach((state, i) => {
      const ry = y + 32 + i * row;
      const on = state.fraction > 0;
      ctx.beginPath();
      ctx.arc(cx + 5, ry - 5, 4.5, 0, Math.PI * 2);
      ctx.fillStyle = on ? state.region.color : "rgba(255, 255, 255, 0.16)";
      ctx.fill();
      text(ctx, state.short, cx + 20, ry, { weight: 520, size: 15, color: on ? INK : DIM });
      const bx = cx + 150;
      const bw = cw - 150 - 50;
      box(ctx, bx, ry - 7.5, bw, 4, 2);
      ctx.fillStyle = "rgba(255, 255, 255, 0.06)";
      ctx.fill();
      if (on) {
        ctx.save();
        ctx.shadowColor = state.region.color;
        ctx.shadowBlur = 8;
        box(ctx, bx, ry - 7.5, Math.max(4, bw * state.fraction), 4, 2);
        ctx.fillStyle = state.region.color;
        ctx.fill();
        ctx.restore();
      }
      text(ctx, percentLabel(state.fraction), cx + cw, ry, { weight: 600, size: 14, color: on ? INK : DIM, align: "right" });
    });
  });
}

function closing(ctx: CanvasRenderingContext2D) {
  const C = t.brain.share.card;
  const y = H - 46;
  text(ctx, C.slogan, M, y, { weight: 560, size: 20, color: INK, track: -0.2 });
  text(ctx, C.site, W - M, y, { weight: 500, size: 16, color: DIM, align: "right" });
}

export async function renderShareCard(fill: BrainFill, stats: BrainStats | null, person: CardPerson, when = new Date()): Promise<Blob> {
  const [images, gem] = await Promise.all([shots(fill), image(`${import.meta.env.BASE_URL}brand/gem.svg`).catch(() => null)]);
  await document.fonts.ready;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d")!;
  backdrop(ctx);
  masthead(ctx, gem, person);
  const panel = { x: M - 24, y: 140, w: W - (M - 24) * 2, h: H - 140 - 100 };
  ctx.save();
  ctx.shadowColor = "rgba(0, 0, 0, 0.55)";
  ctx.shadowBlur = 60;
  ctx.shadowOffsetY = 20;
  box(ctx, panel.x, panel.y, panel.w, panel.h, 36);
  const surface = ctx.createLinearGradient(0, panel.y, 0, panel.y + panel.h);
  surface.addColorStop(0, "#15141f");
  surface.addColorStop(1, "#0b0b12");
  ctx.fillStyle = surface;
  ctx.fill();
  ctx.restore();
  rim(ctx, panel.x, panel.y, panel.w, panel.h, 36, 1.2);
  const inner = { x: panel.x + 32, w: panel.w - 64 };
  const below = identity(ctx, fill, stats, person, panel.y, when);
  sheet(ctx, images, inner.x, below, inner.w, SHEET_H);
  const after = below + SHEET_H;
  metrics(ctx, stats, inner.x + 8, after + 30, inner.w - 16);
  ctx.fillStyle = HAIR;
  ctx.fillRect(inner.x, after + 122, inner.w, 1.25);
  regions(ctx, fill, inner.x + 8, after + 160, inner.w - 16);
  closing(ctx);
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("png"))), "image/png"));
}
