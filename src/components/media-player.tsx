import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Film, Pause, Play, X } from "lucide-react";

import { fileUrl, type MediaItem } from "@/lib/api";
import { formatClock } from "@/lib/format";
import { cn } from "@/lib/utils";
import { t } from "@/i18n";

const PLAYING = "blackshard:media-playing";

export function announcePlaying(el: HTMLMediaElement) {
  window.dispatchEvent(new CustomEvent(PLAYING, { detail: el }));
}

export function onOtherPlaying(own: (el: HTMLMediaElement) => boolean, run: () => void): () => void {
  const onOther = (e: Event) => {
    if (!own((e as CustomEvent<HTMLMediaElement>).detail)) run();
  };
  window.addEventListener(PLAYING, onOther);
  return () => window.removeEventListener(PLAYING, onOther);
}

export function useExclusive(ref: React.RefObject<HTMLMediaElement | null>) {
  useEffect(
    () =>
      onOtherPlaying(
        (el) => el === ref.current,
        () => {
          const el = ref.current;
          if (el && !el.paused) el.pause();
        },
      ),
    [ref],
  );
  return announcePlaying;
}

export function AudioPlayer({ item, className, mediaRef, onTime, onFailed }: { item: Pick<MediaItem, "path">; className?: string; mediaRef?: React.MutableRefObject<HTMLMediaElement | null>; onTime?: (seconds: number) => void; onFailed?: () => void }) {
  const ref = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [current, setCurrent] = useState(0);
  const [duration, setDuration] = useState(0);
  const [failed, setFailed] = useState(false);
  const src = fileUrl(item.path);
  const A = t.attachments;
  const announce = useExclusive(ref);

  function toggle() {
    const el = ref.current;
    if (!el || !src) return;
    if (el.paused) void el.play().catch((err: unknown) => err instanceof DOMException && err.name === "NotSupportedError" && setFailed(true));
    else el.pause();
  }

  return (
    <div className={cn("flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl bg-background/50 px-3 py-2 ring-1 ring-inset ring-border/70", className)}>
      {src && (
        <audio
          ref={(el) => {
            ref.current = el;
            if (mediaRef) mediaRef.current = el;
          }}
          src={src}
          preload="metadata"
          onLoadedMetadata={(e) => setDuration(Number.isFinite(e.currentTarget.duration) ? e.currentTarget.duration : 0)}
          onTimeUpdate={(e) => {
            setCurrent(e.currentTarget.currentTime);
            onTime?.(e.currentTarget.currentTime);
          }}
          onPlay={(e) => {
            setPlaying(true);
            announce(e.currentTarget);
          }}
          onPause={() => setPlaying(false)}
          onEnded={() => setPlaying(false)}
          onError={() => {
            setFailed(true);
            onFailed?.();
          }}
        />
      )}
      <button
        type="button"
        onClick={toggle}
        disabled={!src || failed}
        aria-label={playing ? A.pause : A.play}
        className="grid size-9 shrink-0 cursor-pointer place-items-center rounded-full bg-gradient-to-br from-primary-from to-primary-to text-primary-foreground outline-none transition-transform hover:scale-105 focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:scale-100"
      >
        {playing ? <Pause className="size-4" /> : <Play className="size-4 translate-x-px" />}
      </button>
      {failed ? (
        <span className="text-[12.5px] text-muted-foreground">{A.cannotPlay}</span>
      ) : (
        <>
          <input
            type="range"
            min={0}
            max={duration || 0}
            step={0.1}
            value={Math.min(current, duration || 0)}
            onChange={(e) => {
              if (ref.current) ref.current.currentTime = Number(e.target.value);
            }}
            disabled={!src || !duration}
            aria-label={A.seek}
            aria-valuetext={`${formatClock(current * 1000)} / ${formatClock(duration * 1000)}`}
            className="h-1 min-w-[4.5rem] flex-1 cursor-pointer accent-[var(--brand-violet)]"
          />
          <span className="ml-auto shrink-0 text-[12px] text-muted-foreground tabular-nums">
            {formatClock(current * 1000)} / {formatClock(duration * 1000)}
          </span>
        </>
      )}
    </div>
  );
}

export function VideoThumb({ item, onOpen, label, className }: { item: MediaItem; onOpen: () => void; label?: string; className?: string }) {
  const src = fileUrl(item.path);
  const [failed, setFailed] = useState(false);
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={label ?? t.attachments.playVideo}
      title={label}
      className={cn("group relative cursor-pointer overflow-hidden rounded-lg bg-black/60 ring-1 ring-inset ring-border/70 outline-none focus-visible:ring-2 focus-visible:ring-ring", className)}
    >
      {src && !failed ? (
        <video src={`${src}#t=0.1`} preload="metadata" muted playsInline onError={() => setFailed(true)} className="size-full object-cover transition-transform duration-300 group-hover:scale-[1.03]" />
      ) : (
        <span className="grid size-full place-items-center bg-gradient-to-br from-brand-violet/25 to-brand-cyan/15">
          <Film className="size-7 text-white/70" />
        </span>
      )}
      <span className="absolute inset-0 grid place-items-center">
        <span className="grid size-10 place-items-center rounded-full bg-black/55 text-white ring-1 ring-white/25 backdrop-blur-sm transition-transform group-hover:scale-110">
          <Play className="size-4 translate-x-px" />
        </span>
      </span>
    </button>
  );
}

export function VideoDialog({ item, onClose, actions, notice }: { item: MediaItem | null; onClose: () => void; actions?: ReactNode; notice?: ReactNode }) {
  const [failed, setFailed] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const headRef = useRef<HTMLDivElement>(null);
  const announce = useExclusive(videoRef);
  const open = item !== null;
  const closeHandler = useRef(onClose);
  closeHandler.current = onClose;

  useEffect(() => {
    setFailed(false);
  }, [item?.id]);

  useEffect(() => {
    if (!open) return;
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
  }, [open]);

  if (!item) return null;
  const src = fileUrl(item.path);
  return createPortal(
    <div role="dialog" aria-modal="true" aria-label={item.caption ?? item.originalName} className="fixed inset-0 z-50 flex flex-col bg-background/90 pb-[var(--safe-bottom)] backdrop-blur-xl max-md:bg-background max-md:backdrop-blur-none" onClick={onClose}>
      <div ref={headRef} className="flex items-center justify-between gap-4 px-6 py-4 max-md:px-4 max-md:pt-[max(var(--safe-head),0.75rem)] max-md:pb-3" onClick={(e) => e.stopPropagation()}>
        <div className="min-w-0">
          <p className="truncate text-[14px] font-medium text-foreground">{item.caption ?? item.originalName}</p>
          {item.caption && <p className="truncate text-[12px] text-muted-foreground">{item.originalName}</p>}
        </div>
        <div className="flex shrink-0 items-center gap-2">
        {actions}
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
      {notice && (
        <div className="flex justify-center px-6 pb-3" onClick={(e) => e.stopPropagation()}>
          {notice}
        </div>
      )}
      <div className="flex min-h-0 flex-1 items-center justify-center px-6 pb-8">
        {src && !failed ? (
          <video
            ref={videoRef}
            src={src}
            controls
            autoPlay
            playsInline
            onClick={(e) => e.stopPropagation()}
            onPlay={(e) => announce(e.currentTarget)}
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
