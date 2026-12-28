import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronLeft, ChevronRight, Download, ImageOff, Info, Loader2, X } from "lucide-react";

import { useUi } from "../i18n";
import { cn } from "../utils";
import { Button } from "../button";
import { LightboxShell } from "../lightbox-shell";
import { formatBytes as bytesOf, formatDateTime as dateTimeOf } from "./blackshard/format";
import { DownloadAction, exclusive, type MediaEntry } from "./media";

const SWIPE_PX = 48;

export function Lightbox({ entries, index, onIndex, onClose }: { entries: MediaEntry[]; index: number; onIndex: (index: number) => void; onClose: () => void }) {
  const t = useUi();
  const entry = entries[Math.min(index, entries.length - 1)];
  const [size, setSize] = useState<{ ratio: number; width: number } | null>(null);
  const [broken, setBroken] = useState(false);
  const loaded = size !== null;
  const start = useRef<{ x: number; y: number } | null>(null);
  const many = entries.length > 1;
  const hasPrev = index > 0;
  const hasNext = index < entries.length - 1;
  const step = useCallback(
    (delta: -1 | 1) => {
      const next = index + delta;
      if (next >= 0 && next < entries.length) onIndex(next);
    },
    [entries.length, index, onIndex],
  );
  useEffect(() => {
    setSize(null);
    setBroken(false);
    for (const n of [entries[index - 1], entries[index + 1]]) if (n) new Image().src = n.url;
  }, [entries, index]);
  const position = many ? t.media.position(index + 1, entries.length) : null;
  const save = () => {
    const a = document.createElement("a");
    a.href = entry.url;
    a.download = entry.name;
    a.rel = "noopener";
    document.body.append(a);
    a.click();
    a.remove();
  };
  return (
    <LightboxShell
      label={t.media.viewer}
      onClose={onClose}
      onStep={many ? step : undefined}
      leading={
        <div className="min-w-0">
          <p className="truncate text-[14px] font-medium text-foreground" title={entry.name}>
            {entry.name}
          </p>
          <p data-lightbox-meta className="truncate text-[12px] text-muted-foreground tabular-nums">{[entry.date ? dateTimeOf(entry.date) : null, entry.size ? bytesOf(entry.size) : null, position].filter(Boolean).join(" · ")}</p>
        </div>
      }
      actions={
        <>
          {entry.details && (
            <Button
              variant="ghost"
              size="sm"
              className="max-md:hidden"
              data-lightbox-details
              onClick={() => {
                const details = entry.details;
                onClose();
                details?.();
              }}
            >
              <Info /> {t.media.details}
            </Button>
          )}
          <Button variant="outline" size="sm" onClick={save} disabled={broken} aria-label={t.media.downloadNamed(entry.name)} className="max-md:size-11 max-md:rounded-full max-md:bg-card/85 max-md:p-0 max-md:shadow-lg max-md:ring-1 max-md:ring-inset max-md:ring-white/15 max-md:[&_svg]:size-5">
            <Download />
            <span className="max-md:sr-only">{t.media.download}</span>
          </Button>
        </>
      }
    >
      <div className="flex min-h-0 flex-1 flex-col">
        <div
          className="relative flex min-h-0 flex-1 touch-pan-y items-center justify-center px-20 pb-4 select-none [--stage-pad:10rem] max-md:px-3 max-md:[--stage-pad:1.5rem]"
          aria-description={many ? t.media.swipeHint : undefined}
          onPointerDown={(e) => {
            start.current = { x: e.clientX, y: e.clientY };
          }}
          onPointerUp={(e) => {
            const from = start.current;
            start.current = null;
            if (!from || !many) return;
            const dx = e.clientX - from.x;
            if (Math.abs(dx) > SWIPE_PX && Math.abs(dx) > Math.abs(e.clientY - from.y)) step(dx < 0 ? 1 : -1);
          }}
        >
          {many && (
            <Button variant="ghost" size="icon" className="absolute top-1/2 left-4 -translate-y-1/2 max-md:hidden" onClick={() => step(-1)} disabled={!hasPrev} aria-label={t.media.previous}>
              <ChevronLeft />
            </Button>
          )}
          {broken ? (
            <div role="status" className="flex max-w-sm flex-col items-center gap-3 rounded-2xl bg-card/60 px-6 py-8 text-center ring-1 ring-inset ring-border/70">
              <span className="grid size-12 place-items-center rounded-2xl bg-muted/40 text-muted-foreground ring-1 ring-inset ring-border/60">
                <ImageOff className="size-5" />
              </span>
              <p className="text-[15px] font-medium text-foreground">{t.media.missingTitle}</p>
              <p className="text-[13px] leading-5 text-muted-foreground">{t.media.missingBody}</p>
            </div>
          ) : (
            <div className="relative grid max-h-full max-w-full place-items-center">
              {!loaded && (
                <span role="status" className="absolute inset-0 grid place-items-center text-muted-foreground">
                  <Loader2 className="size-6 animate-spin" />
                  <span className="sr-only">{t.media.loading}</span>
                </span>
              )}
              <img
                key={entry.id}
                src={entry.url}
                alt={entry.name}
                draggable={false}
                onLoad={(e) => {
                  const img = e.currentTarget;
                  const vector = /\.svg($|\?)/i.test(entry.url) || /svg/.test(entry.name);
                  setSize({ ratio: img.naturalWidth && img.naturalHeight ? img.naturalWidth / img.naturalHeight : 4 / 3, width: vector || !img.naturalWidth ? 1400 : img.naturalWidth });
                }}
                onError={() => setBroken(true)}
                data-lightbox-image
                data-lightbox-width={size?.width}
                data-lightbox-ratio={size?.ratio}
                style={size ? { width: `min(${size.width}px, 1400px, calc(100vw - var(--stage-pad)), calc((100dvh - var(--safe-head) - var(--safe-bottom) - 11rem) * ${size.ratio}))`, aspectRatio: String(size.ratio) } : undefined}
                className={cn("block h-auto rounded-xl object-contain shadow-[0_40px_80px_-30px_rgb(0_0_0/0.8)] ring-1 ring-inset ring-border/70 transition-opacity duration-300", loaded ? "opacity-100" : "size-40 opacity-0")}
              />
            </div>
          )}
          {many && (
            <Button variant="ghost" size="icon" className="absolute top-1/2 right-4 -translate-y-1/2 max-md:hidden" onClick={() => step(1)} disabled={!hasNext} aria-label={t.media.next}>
              <ChevronRight />
            </Button>
          )}
        </div>
        <div className="flex min-h-12 flex-col items-center justify-center gap-2 px-4 pb-4">
          {many && (
            <div className="flex items-center gap-4 md:hidden">
              <Button variant="outline" size="icon" className="size-11 rounded-full" onClick={() => step(-1)} disabled={!hasPrev} aria-label={t.media.previous}>
                <ChevronLeft />
              </Button>
              <span className="min-w-14 text-center text-[12.5px] text-muted-foreground tabular-nums">{position}</span>
              <Button variant="outline" size="icon" className="size-11 rounded-full" onClick={() => step(1)} disabled={!hasNext} aria-label={t.media.next}>
                <ChevronRight />
              </Button>
            </div>
          )}
        </div>
      </div>
    </LightboxShell>
  );
}

export function VideoDialog({ url, name, onClose }: { url: string; name: string; onClose: () => void }) {
  const t = useUi();
  const [failed, setFailed] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const headRef = useRef<HTMLDivElement>(null);
  const closeHandler = useRef(onClose);
  closeHandler.current = onClose;
  useEffect(() => {
    const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeRef.current?.focus();
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        closeHandler.current();
      } else if (e.key === "Tab") {
        const stops = [...(headRef.current?.querySelectorAll<HTMLElement>("button:not([disabled])") ?? []), videoRef.current].filter((el): el is HTMLElement => el !== null);
        if (stops.length === 0) return;
        e.preventDefault();
        const at = stops.indexOf(document.activeElement as HTMLElement);
        stops[(at + (e.shiftKey ? stops.length - 1 : 1)) % stops.length].focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = previousOverflow;
      previouslyFocused?.focus();
    };
  }, []);
  return createPortal(
    <div role="dialog" aria-modal="true" aria-label={name} className="fixed inset-0 z-[160] flex flex-col bg-background/90 pb-[var(--safe-bottom)] backdrop-blur-xl max-md:bg-background max-md:backdrop-blur-none" onClick={onClose}>
      <div ref={headRef} className="flex items-center justify-between gap-4 px-6 py-4 max-md:px-4 max-md:pt-[max(var(--safe-head),0.75rem)] max-md:pb-3" onClick={(e) => e.stopPropagation()}>
        <div className="min-w-0">
          <p className="truncate text-[14px] font-medium text-foreground">{name}</p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <DownloadAction url={url} name={name} />
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label={t.attachments.closeVideo}
            className="grid size-9 shrink-0 cursor-pointer place-items-center rounded-lg text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring max-md:size-11 max-md:rounded-full max-md:bg-card/85 max-md:text-foreground max-md:shadow-lg max-md:ring-1 max-md:ring-inset max-md:ring-white/15"
          >
            <X className="size-5" />
          </button>
        </div>
      </div>
      <div className="flex justify-center px-6 pb-3" onClick={(e) => e.stopPropagation()} />
      <div className="flex min-h-0 flex-1 items-center justify-center px-6 pb-8">
        {!failed ? (
          <video
            ref={videoRef}
            data-video-player
            src={url}
            controls
            autoPlay
            playsInline
            onClick={(e) => e.stopPropagation()}
            onPlay={(e) => exclusive(e.currentTarget)}
            onError={() => setFailed(true)}
            className="max-h-full max-w-full rounded-xl bg-black shadow-2xl outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        ) : (
          <p className="text-[14px] text-muted-foreground">{t.attachments.cannotPlay}</p>
        )}
      </div>
    </div>,
    document.body,
  );
}
