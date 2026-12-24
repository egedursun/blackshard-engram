import { memo, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { Brush, ImageOff, Music } from "lucide-react";

import { useUi } from "../i18n";
import { cn } from "../utils";
import { hasDetails, MadeDetailsDialog, Unprompted, useMedia, type MadeMeta } from "./media";

const MAX_HEIGHT_REM = 22;
const MAX_WIDTH_REM = 34;
const RADIUS = 12;
const STROKE = 2;
const SONG_WIDTH = "min(100%, 34rem)";

export const RATIOS: Record<string, number> = { landscape: 1280 / 720, portrait: 720 / 1280, square: 1 };

export function ratioOf(orientation: unknown, width?: number | null, height?: number | null): number {
  if (width && height) return width / height;
  return RATIOS[String(orientation ?? "landscape")] ?? RATIOS.landscape;
}

export function frameWidth(ratio: number): string {
  return `min(100%, ${MAX_WIDTH_REM}rem, ${(MAX_HEIGHT_REM * ratio).toFixed(2)}rem)`;
}

function outline(w: number, h: number, inset: number, radius: number): string {
  const x0 = inset;
  const y0 = inset;
  const x1 = w - inset;
  const y1 = h - inset;
  const r = Math.max(0, Math.min(radius, (x1 - x0) / 2, (y1 - y0) / 2));
  const mid = w / 2;
  return [`M ${mid} ${y0}`, `H ${x1 - r}`, `A ${r} ${r} 0 0 1 ${x1} ${y0 + r}`, `V ${y1 - r}`, `A ${r} ${r} 0 0 1 ${x1 - r} ${y1}`, `H ${x0 + r}`, `A ${r} ${r} 0 0 1 ${x0} ${y1 - r}`, `V ${y0 + r}`, `A ${r} ${r} 0 0 1 ${x0 + r} ${y0}`, "Z"].join(" ");
}

function useSize<T extends HTMLElement>() {
  const ref = useRef<T | null>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      setSize((s) => (s && Math.abs(s.w - width) < 0.5 && Math.abs(s.h - height) < 0.5 ? s : { w: width, h: height }));
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return { ref, size };
}

const GLOW = "[filter:drop-shadow(0_0_3px_color-mix(in_oklab,var(--brand-cyan)_55%,transparent))]";

export function TraceRing({ percent }: { percent: number | null }) {
  const gradient = useId();
  const { ref, size } = useSize<HTMLSpanElement>();
  const dash = percent === null ? 0 : Math.max(0, Math.min(100, percent));
  const inset = STROKE / 2 + 0.5;
  const path = size ? outline(size.w, size.h, inset, RADIUS - inset) : null;
  return (
    <span ref={ref} data-trace-ring className="pointer-events-none absolute inset-0" aria-hidden="true">
      {size && path && (
        <svg className="absolute inset-0 overflow-visible" width={size.w} height={size.h} viewBox={`0 0 ${size.w} ${size.h}`}>
          <defs>
            <linearGradient id={gradient} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" style={{ stopColor: "var(--brand-lavender)" }} />
              <stop offset="0.55" style={{ stopColor: "var(--brand-cyan)" }} />
              <stop offset="1" style={{ stopColor: "var(--brand-pink)" }} />
            </linearGradient>
          </defs>
          <path d={path} fill="none" strokeWidth="1" style={{ stroke: "color-mix(in oklab, var(--foreground) 9%, transparent)" }} />
          {percent === null ? (
            <path d={path} fill="none" stroke={`url(#${gradient})`} strokeWidth={STROKE} strokeLinecap="round" strokeLinejoin="round" pathLength={100} strokeDasharray="12 88" className={cn("animate-[trace_2.4s_linear_infinite] motion-reduce:animate-none", GLOW)} />
          ) : (
            dash > 0 && <path d={path} fill="none" stroke={`url(#${gradient})`} strokeWidth={STROKE} strokeLinecap="round" strokeLinejoin="round" pathLength={100} strokeDasharray={`${dash} ${100 - dash}`} className={cn("transition-[stroke-dasharray] duration-700 ease-out motion-reduce:transition-none", GLOW)} />
          )}
        </svg>
      )}
    </span>
  );
}

function Caption({ title, muted, trailing }: { title: string; muted?: boolean; trailing?: ReactNode }) {
  return (
    <span className="flex items-center gap-2 px-3 py-2 text-[12.5px]">
      <Brush className="size-3.5 shrink-0 text-brand-lavender" aria-hidden="true" />
      <span className={cn("min-w-0 flex-1 leading-5 [overflow-wrap:anywhere]", muted ? "text-muted-foreground" : "text-foreground/90")}>{title}</span>
      {trailing}
    </span>
  );
}

const GLOW_BG = "bg-[radial-gradient(120%_90%_at_30%_20%,color-mix(in_oklab,var(--brand-violet)_16%,transparent),transparent_60%),radial-gradient(90%_80%_at_80%_90%,color-mix(in_oklab,var(--brand-cyan)_10%,transparent),transparent_60%)]";
const SHIMMER = "animate-shimmer bg-[linear-gradient(110deg,transparent_35%,color-mix(in_oklab,var(--foreground)_4.5%,transparent)_50%,transparent_65%)] bg-[length:200%_100%] motion-reduce:animate-none";

export function DrawingPending({ ratio, title, label, percent, stage }: { ratio: number; title: string; label: string; percent: number | null; stage?: string }) {
  return (
    <div data-made-pending="draw" data-stage={stage ?? ""} data-ratio={ratio.toFixed(3)} role="status" aria-label={percent === null ? label : `${label} ${percent}%`} className="relative" style={{ width: frameWidth(ratio) }}>
      <div className="overflow-hidden rounded-xl bg-card/60">
        <div className="relative" style={{ aspectRatio: String(ratio) }}>
          <span className={cn("absolute inset-0", GLOW_BG)} aria-hidden="true" />
          <span className={cn("absolute inset-0", SHIMMER)} aria-hidden="true" />
          <span className="absolute inset-0 grid place-items-center p-4">
            <span className="flex flex-col items-center gap-1.5 text-center">
              <span data-percent className={cn("font-semibold text-foreground tabular-nums transition-opacity", ratio < 1 ? "text-[22px]" : "text-[26px]", percent === null && "opacity-0")} aria-hidden="true">
                {percent ?? 0}%
              </span>
              <span className="text-[12px] text-muted-foreground">{label}</span>
            </span>
          </span>
        </div>
        <Caption title={title || label} muted />
      </div>
      <TraceRing percent={percent} />
    </div>
  );
}

export function SongShell({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cn("relative overflow-hidden rounded-xl bg-card/60 ring-1 ring-inset ring-border/60", className)} style={{ width: SONG_WIDTH }}>
      <span className="pointer-events-none absolute inset-0 bg-[radial-gradient(90%_140%_at_0%_0%,color-mix(in_oklab,var(--brand-violet)_14%,transparent),transparent_60%),radial-gradient(70%_120%_at_100%_100%,color-mix(in_oklab,var(--brand-cyan)_8%,transparent),transparent_60%)]" aria-hidden="true" />
      <div className="relative">{children}</div>
    </div>
  );
}

export function SongPending({ tool = "compose", title, label, percent, stage, icon: Icon = Music }: { tool?: string; title: string; label: string; percent: number | null; stage?: string; icon?: typeof Music }) {
  return (
    <div data-made-pending={tool} data-stage={stage ?? ""} role="status" aria-label={percent === null ? label : `${label} ${percent}%`} className="relative" style={{ width: SONG_WIDTH }}>
      <SongShell className="ring-0">
        <div className="flex items-center gap-3 px-3.5 py-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-full bg-brand-violet/15 text-brand-lavender ring-1 ring-inset ring-brand-violet/30">
            <Icon className="size-4 animate-pulse motion-reduce:animate-none" aria-hidden="true" />
          </span>
          <span className="min-w-0 flex-1 space-y-1">
            <span className="block text-[13px] leading-5 font-medium [overflow-wrap:anywhere] text-foreground/90">{title || label}</span>
            <span className="flex items-center gap-2 text-[12px] text-muted-foreground">
              <span>{label}</span>
              {percent !== null && <span className="tabular-nums">{percent}%</span>}
            </span>
          </span>
          <span data-equalizer className="flex h-6 shrink-0 items-end gap-[3px]" aria-hidden="true">
            {[0, 1, 2, 3, 4].map((i) => (
              <span key={i} className="w-[3px] origin-bottom animate-[equalize_1.1s_ease-in-out_infinite] rounded-full bg-gradient-to-t from-brand-violet to-brand-cyan motion-reduce:animate-none" style={{ animationDelay: `${i * 0.13}s`, height: `${40 + ((i * 37) % 60)}%` }} />
            ))}
          </span>
        </div>
      </SongShell>
      <TraceRing percent={percent} />
    </div>
  );
}

export async function gone(url: string): Promise<boolean> {
  try {
    const r = await fetch(url, { method: "HEAD", credentials: "same-origin" });
    return r.status === 404 || r.status === 410;
  } catch {
    return false;
  }
}

type Look = "loading" | "ready" | "gone" | "broken";

export const DrawingView = memo(function DrawingView({ id, url, title, ratio: given, meta, size, source }: { id: string; url: string; title: string; ratio?: number | null; meta?: MadeMeta | null; size?: number; source: "record" | "file" }) {
  const t = useUi();
  const [look, setLook] = useState<Look>("loading");
  const [natural, setNatural] = useState<number | null>(null);
  const [details, setDetails] = useState(false);
  const ratio = given ?? natural ?? RATIOS.landscape;
  const detailed = !!meta && hasDetails(meta);
  const entry = useMemo(() => ({ id, url, name: title, size, details: detailed ? () => setDetails(true) : undefined }), [id, url, title, size, detailed]);
  const { open, standalone } = useMedia(entry);
  useEffect(() => setLook("loading"), [url]);
  const failed = () => {
    void gone(url).then((g) => setLook(g ? "gone" : "broken"));
  };
  if (look === "gone" || look === "broken") {
    return (
      <span data-drawing={source} data-missing={look} className="my-1 block overflow-hidden rounded-xl bg-card/40 ring-1 ring-inset ring-border/60" style={{ width: frameWidth(ratio) }}>
        <span className="grid place-items-center bg-muted/20 text-muted-foreground" style={{ aspectRatio: String(ratio) }}>
          <ImageOff className="size-6" aria-hidden="true" />
        </span>
        {look === "gone" && source === "record" ? <Caption title={t.drawing.deleted} muted /> : <Caption title={title} muted trailing={<span className="shrink-0 text-[11.5px] text-muted-foreground">{t.media.missingShort}</span>} />}
      </span>
    );
  }
  return (
    <>
      <button
        type="button"
        data-drawing={source}
        data-chat-media={id}
        onClick={open}
        aria-label={t.drawing.open(title)}
        aria-busy={look === "loading" || undefined}
        className="group my-1 block max-w-full cursor-zoom-in overflow-hidden rounded-xl bg-card/60 text-left ring-1 ring-inset ring-border/60 outline-none transition-shadow hover:ring-border focus-visible:ring-2 focus-visible:ring-ring"
        style={{ width: frameWidth(ratio) }}
      >
        <span className="relative block overflow-hidden bg-black/25" style={{ aspectRatio: String(ratio) }}>
          {look === "loading" && (
            <>
              <span className={cn("absolute inset-0", GLOW_BG)} aria-hidden="true" />
              <span className={cn("absolute inset-0", SHIMMER)} aria-hidden="true" />
            </>
          )}
          <img
            data-file="image"
            src={url}
            alt={title}
            draggable={false}
            onLoad={(e) => {
              const img = e.currentTarget;
              if (!given && img.naturalWidth && img.naturalHeight) setNatural(img.naturalWidth / img.naturalHeight);
              setLook("ready");
            }}
            onError={failed}
            className={cn("size-full object-cover transition-[opacity,transform] duration-700 ease-out group-hover:scale-[1.015] motion-reduce:transition-none", look === "ready" ? "opacity-100" : "opacity-0")}
          />
        </span>
        <Caption title={title} trailing={<Unprompted />} />
      </button>
      {standalone}
      {details && meta && <MadeDetailsDialog meta={meta} name={title} onClose={() => setDetails(false)} />}
    </>
  );
});
