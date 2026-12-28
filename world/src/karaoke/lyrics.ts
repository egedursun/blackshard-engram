import { TONES } from "../scene/theme";
import type { KaraokeView } from "../protocol/KaraokeView";

const T = TONES.karaoke;

export const LYRIC = {
  px: [1024, 552] as [number, number],
  pad: 56,
  title: "700 34px system-ui, -apple-system, 'Segoe UI', sans-serif",
  now: "800 58px system-ui, -apple-system, 'Segoe UI', sans-serif",
  side: "600 40px system-ui, -apple-system, 'Segoe UI', sans-serif",
  section: "700 26px system-ui, -apple-system, 'Segoe UI', sans-serif",
  steps: 48,
};

export type Row = { text: string; state: "past" | "now" | "next" };

export type Shown = { key: string; rows: Row[]; progress: number; section: string | null; title: string; own: boolean; idle: boolean };

export function lineAt(view: KaraokeView, ms: number): number {
  let k = -1;
  for (let i = 0; i < view.lines.length; i++) if (view.lines[i].at_ms <= ms) k = i;
  return k;
}

export function shownAt(view: KaraokeView | null, ms: number): Shown {
  if (!view || view.lines.length === 0) return { key: `idle:${view?.song_id ?? ""}`, rows: [], progress: 0, section: null, title: view?.title ?? "", own: view?.recorded === true, idle: true };
  const k = lineAt(view, ms);
  const cur = view.lines[Math.max(0, k)];
  const progress = k < 0 ? 0 : Math.min(1, Math.max(0, (ms - cur.at_ms) / Math.max(1, cur.end_ms - cur.at_ms)));
  const rows: Row[] = [];
  if (k > 0) rows.push({ text: view.lines[k - 1].text, state: "past" });
  if (k >= 0) rows.push({ text: cur.text, state: "now" });
  for (let i = Math.max(0, k + 1); i < Math.min(view.lines.length, k + 3); i++) rows.push({ text: view.lines[i].text, state: "next" });
  const step = Math.round(progress * LYRIC.steps);
  return { key: `${view.song_id}:${k}:${step}`, rows, progress: step / LYRIC.steps, section: k >= 0 ? cur.section : view.lines[0].section, title: view.title, own: view.recorded === true, idle: false };
}

function fit(g: CanvasRenderingContext2D, text: string, max: number, font: string): string {
  g.font = font;
  if (g.measureText(text).width <= max) return text;
  let s = text;
  while (s.length > 1 && g.measureText(`${s}…`).width > max) s = s.slice(0, -1);
  return `${s}…`;
}

export function drawLyrics(g: CanvasRenderingContext2D, shown: Shown, w = LYRIC.px[0], h = LYRIC.px[1]): void {
  const grad = g.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, T.screenGlow);
  grad.addColorStop(1, T.screen);
  g.fillStyle = grad;
  g.fillRect(0, 0, w, h);
  g.fillStyle = T.nosing;
  g.fillRect(0, h - 10, w, 10);
  g.textBaseline = "middle";
  g.textAlign = "left";
  g.font = LYRIC.title;
  g.fillStyle = T.posterInk;
  const max = w - LYRIC.pad * 2;
  g.fillText(fit(g, shown.title ? `♪ ${shown.title}` : "♪ KARAOKE", max, LYRIC.title), LYRIC.pad, 52);
  if (shown.section) {
    g.font = LYRIC.section;
    g.fillStyle = T.beamCyan;
    g.textAlign = "right";
    g.fillText(fit(g, shown.section.toUpperCase(), max / 2, LYRIC.section), w - LYRIC.pad, 52);
    g.textAlign = "left";
  }
  if (shown.idle) {
    g.font = LYRIC.now;
    g.fillStyle = T.neon;
    g.textAlign = "center";
    g.fillText("KARAOKE", w / 2, h / 2 + 20);
    g.textAlign = "left";
    return;
  }
  const rowH = 96;
  const top = 150;
  shown.rows.forEach((r, i) => {
    const y = top + i * rowH;
    const font = r.state === "now" ? LYRIC.now : LYRIC.side;
    const text = fit(g, r.text, max, font);
    g.font = font;
    if (r.state === "past") {
      g.fillStyle = T.discoDeep;
      g.fillText(text, LYRIC.pad, y);
      return;
    }
    if (r.state === "next") {
      g.fillStyle = T.page;
      g.fillText(text, LYRIC.pad, y);
      return;
    }
    const tw = g.measureText(text).width;
    g.fillStyle = T.page;
    g.fillText(text, LYRIC.pad, y);
    g.save();
    g.beginPath();
    g.rect(LYRIC.pad, y - rowH / 2, tw * shown.progress, rowH);
    g.clip();
    g.fillStyle = T.neon;
    g.fillText(text, LYRIC.pad, y);
    g.restore();
  });
}
