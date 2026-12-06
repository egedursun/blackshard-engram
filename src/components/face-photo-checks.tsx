import { Check, X } from "lucide-react";

import { cn } from "@/lib/utils";
import { t } from "@/i18n";

export interface Quality {
  brightness: number;
  contrast: number;
  sharpness: number;
}

type Level = "good" | "warn" | "bad";

export interface CheckItem {
  level: Level;
  label: string;
  hint: string;
}

const SAMPLE_WIDTH = 160;

export function measure(source: CanvasImageSource, width: number, height: number, canvas = document.createElement("canvas")): Quality {
  const w = SAMPLE_WIDTH;
  const h = Math.max(1, Math.round((height / width) * w));
  if (canvas.width !== w) canvas.width = w;
  if (canvas.height !== h) canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return { brightness: 0.5, contrast: 0.2, sharpness: 50 };
  ctx.drawImage(source, 0, 0, w, h);
  const rw = Math.round(w * 0.4);
  const rh = Math.round(h * 0.6);
  const data = ctx.getImageData(Math.round(w * 0.3), Math.round(h * 0.15), rw, rh).data;
  const lum = new Float32Array(rw * rh);
  let sum = 0;
  for (let i = 0; i < lum.length; i++) {
    const v = (0.2126 * data[i * 4] + 0.7152 * data[i * 4 + 1] + 0.0722 * data[i * 4 + 2]) / 255;
    lum[i] = v;
    sum += v;
  }
  const mean = sum / lum.length;
  let variance = 0;
  for (const v of lum) variance += (v - mean) ** 2;
  let lap = 0;
  let count = 0;
  for (let y = 1; y < rh - 1; y++) {
    for (let x = 1; x < rw - 1; x++) {
      const i = y * rw + x;
      const l = 4 * lum[i] - lum[i - 1] - lum[i + 1] - lum[i - rw] - lum[i + rw];
      lap += l * l;
      count++;
    }
  }
  return { brightness: mean, contrast: Math.sqrt(variance / lum.length), sharpness: (lap / Math.max(1, count)) * 10000 };
}

export function assess(q: Quality): CheckItem[] {
  const light: Level = q.brightness < 0.22 ? "bad" : q.brightness < 0.32 || q.brightness > 0.86 ? "warn" : "good";
  const sharp: Level = q.sharpness < 4 ? "bad" : q.sharpness < 9 ? "warn" : "good";
  const flat: Level = q.contrast < 0.05 ? "warn" : "good";
  const c = t.face.capture.checks;
  return [
    { level: light, label: c.light, hint: light === "good" ? c.lightGood : q.brightness < 0.32 ? c.tooDark : c.tooBright },
    { level: sharp, label: c.sharpness, hint: sharp === "good" ? c.sharp : c.blurry },
    { level: flat, label: c.detail, hint: flat === "good" ? c.detailGood : c.flat },
  ];
}

export function Checks({ items }: { items: CheckItem[] }) {
  return (
    <ul className="flex flex-wrap gap-2">
      {items.map((c) => (
        <li
          key={c.label}
          className={cn(
            "flex max-w-full items-center gap-1.5 rounded-full px-2.5 py-1 text-[12px] leading-4 ring-1 ring-inset",
            c.level === "good" && "bg-success/10 text-success ring-success/35",
            c.level === "warn" && "bg-warning/10 text-warning ring-warning/40",
            c.level === "bad" && "bg-destructive/10 text-destructive ring-destructive/40",
          )}
        >
          <span className="shrink-0 font-medium">{c.label}</span>
          <span className="min-w-0 opacity-90">· {c.hint}</span>
        </li>
      ))}
    </ul>
  );
}

export function FaceGuide() {
  const g = t.face.capture.guide;
  return (
    <PhotoGuide
      items={[
        { ok: true, text: g.frontal },
        { ok: true, text: g.light },
        { ok: true, text: g.framing },
        { ok: true, text: g.expression },
        { ok: false, text: g.cover },
        { ok: false, text: g.backlight },
        { ok: false, text: g.angle },
      ]}
    />
  );
}

export function PhotoGuide({ items }: { items: { ok: boolean; text: string }[] }) {
  return (
    <div className="grid gap-x-6 gap-y-2 sm:grid-cols-2">
      {items.map((item) => (
        <div key={item.text} className="flex items-start gap-2.5 text-[13px] leading-5">
          <span
            className={cn(
              "mt-0.5 grid size-4.5 shrink-0 place-items-center rounded-full",
              item.ok ? "bg-success/15 text-success" : "bg-destructive/15 text-destructive",
            )}
          >
            {item.ok ? <Check className="size-3" strokeWidth={3} /> : <X className="size-3" strokeWidth={3} />}
          </span>
          <span className="text-foreground/90">{item.text}</span>
        </div>
      ))}
    </div>
  );
}
