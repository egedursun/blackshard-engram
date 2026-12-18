import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import { AlertTriangle, Gauge, Pause, Play, RotateCcw, RotateCw } from "lucide-react";

import type { ExperienceSegment, ExperienceSpeaker } from "@/lib/api";
import { speakerTone } from "@/lib/experiences";
import { formatClock } from "@/lib/format";
import { locale, t } from "@/i18n";
import { cn, prefs } from "@/lib/utils";

const SPEEDS = [0.75, 1, 1.25, 1.5, 1.75, 2] as const;
const SPEED_KEY = "blackshard.experienceSpeed";
const SKIP_MS = 10_000;

export interface PlayerHandle {
  seek: (ms: number, play?: boolean) => void;
  toggle: () => void;
}

interface Props {
  src: string;
  durationMs: number;
  segments: ExperienceSegment[];
  speakers: ExperienceSpeaker[];
  onActiveChange: (seq: number | null) => void;
  onPlayingChange: (playing: boolean) => void;
}

function activeAt(segments: ExperienceSegment[], ms: number): number | null {
  let lo = 0;
  let hi = segments.length - 1;
  let found: ExperienceSegment | null = null;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const s = segments[mid];
    if ((s.startMs ?? 0) <= ms) {
      found = s;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  if (!found || found.endMs === null) return null;
  return ms <= found.endMs + 400 ? found.seq : null;
}

export const ExperiencePlayer = forwardRef<PlayerHandle, Props>(function ExperiencePlayer({ src, durationMs, segments, speakers, onActiveChange, onPlayingChange }, ref) {
  const audio = useRef<HTMLAudioElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const [playing, setPlaying] = useState(false);
  const [current, setCurrent] = useState(0);
  const [duration, setDuration] = useState(durationMs);
  const [hover, setHover] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [speedIndex, setSpeedIndex] = useState(() => {
    const index = SPEEDS.indexOf(Number(prefs.get(SPEED_KEY)) as (typeof SPEEDS)[number]);
    return index === -1 ? 1 : index;
  });
  const lastActive = useRef<number | null>(null);
  const pendingSeek = useRef<{ ms: number; play: boolean } | null>(null);
  const timed = useMemo(() => segments.filter((s) => s.startMs !== null).sort((a, b) => (a.startMs ?? 0) - (b.startMs ?? 0)), [segments]);
  const total = Math.max(duration, 1);

  const report = useCallback(
    (ms: number) => {
      setCurrent(ms);
      const seq = activeAt(timed, ms);
      if (seq !== lastActive.current) {
        lastActive.current = seq;
        onActiveChange(seq);
      }
    },
    [timed, onActiveChange],
  );

  useEffect(() => {
    const a = audio.current;
    if (!a) return;
    const onPlay = () => {
      setPlaying(true);
      onPlayingChange(true);
    };
    const onPause = () => {
      setPlaying(false);
      onPlayingChange(false);
    };
    const onMeta = () => {
      if (Number.isFinite(a.duration) && a.duration > 0) setDuration(a.duration * 1000);
      setError(null);
      const queued = pendingSeek.current;
      if (queued) {
        pendingSeek.current = null;
        a.currentTime = queued.ms / 1000;
        if (queued.play) void a.play().catch(() => setError(t.experiences.player.startError));
      }
    };
    const onTime = () => report(a.currentTime * 1000);
    const onError = () => setError(t.experiences.player.playError);
    a.addEventListener("play", onPlay);
    a.addEventListener("pause", onPause);
    a.addEventListener("ended", onPause);
    a.addEventListener("loadedmetadata", onMeta);
    a.addEventListener("durationchange", onMeta);
    a.addEventListener("timeupdate", onTime);
    a.addEventListener("seeked", onTime);
    a.addEventListener("error", onError);
    return () => {
      a.removeEventListener("play", onPlay);
      a.removeEventListener("pause", onPause);
      a.removeEventListener("ended", onPause);
      a.removeEventListener("loadedmetadata", onMeta);
      a.removeEventListener("durationchange", onMeta);
      a.removeEventListener("timeupdate", onTime);
      a.removeEventListener("seeked", onTime);
      a.removeEventListener("error", onError);
    };
  }, [src, report, onPlayingChange]);

  useEffect(() => {
    if (!playing) return;
    let frame = 0;
    const tick = () => {
      const a = audio.current;
      if (a) report(a.currentTime * 1000);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [playing, report]);

  useEffect(() => {
    if (audio.current) audio.current.playbackRate = SPEEDS[speedIndex];
    prefs.set(SPEED_KEY, String(SPEEDS[speedIndex]));
  }, [speedIndex, src]);

  useEffect(() => {
    const a = audio.current;
    return () => {
      a?.pause();
      onPlayingChange(false);
    };
  }, [onPlayingChange]);

  const seek = useCallback(
    (ms: number, play = false) => {
      const a = audio.current;
      if (!a) return;
      const clamped = Math.max(0, Math.min(ms, total - 50));
      report(clamped);
      if (a.readyState === HTMLMediaElement.HAVE_NOTHING) {
        pendingSeek.current = { ms: clamped, play };
        return;
      }
      a.currentTime = clamped / 1000;
      if (play) void a.play().catch(() => setError(t.experiences.player.startError));
    },
    [report, total],
  );

  const toggle = useCallback(() => {
    const a = audio.current;
    if (!a) return;
    if (a.paused) void a.play().catch(() => setError(t.experiences.player.startError));
    else a.pause();
  }, []);

  useImperativeHandle(ref, () => ({ seek, toggle }), [seek, toggle]);

  const positionAt = (clientX: number) => {
    const el = track.current;
    if (!el) return 0;
    const r = el.getBoundingClientRect();
    return Math.max(0, Math.min(1, (clientX - r.left) / r.width)) * total;
  };

  const blocks = useMemo(() => {
    const out: { left: number; width: number; key: string | null }[] = [];
    for (const s of timed) {
      if (s.endMs === null || s.startMs === null) continue;
      const left = (s.startMs / total) * 100;
      const width = Math.max(0.12, ((s.endMs - s.startMs) / total) * 100);
      const last = out[out.length - 1];
      if (last && last.key === s.speaker && left - (last.left + last.width) < 0.25) last.width = left + width - last.left;
      else out.push({ left, width, key: s.speaker });
    }
    return out.map((b, i) => <span key={i} className={cn("absolute inset-y-1 rounded-[3px]", speakerTone(speakers, b.key).dot)} style={{ left: `${b.left}%`, width: `${b.width}%` }} />);
  }, [timed, total, speakers]);

  const progress = Math.min(100, (current / total) * 100);
  const speedText = new Intl.NumberFormat(locale(), { maximumFractionDigits: 2 }).format(SPEEDS[speedIndex]);
  const iconButton = "grid size-8 shrink-0 cursor-pointer place-items-center rounded-full text-muted-foreground outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40";

  return (
    <div
      className="rounded-2xl bg-card/90 px-4 py-3 ring-1 ring-inset ring-border/70 shadow-[0_12px_32px_-18px_rgb(0_0_0/0.8)] backdrop-blur-md"
      onKeyDown={(e) => {
        if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement) return;
        if (e.key === " ") {
          if (e.target instanceof HTMLButtonElement) return;
          e.preventDefault();
          toggle();
        } else if (e.key === "ArrowRight") {
          e.preventDefault();
          seek(current + 5000, playing);
        } else if (e.key === "ArrowLeft") {
          e.preventDefault();
          seek(current - 5000, playing);
        } else if (e.key === "Home" || e.key === "End") {
          e.preventDefault();
          seek(e.key === "Home" ? 0 : total, playing);
        }
      }}
    >
      <audio ref={audio} src={src || undefined} preload="metadata" className="hidden" />
      <div className="flex items-center gap-2 max-md:flex-wrap max-md:gap-y-1.5">
        <button type="button" onClick={() => seek(current - SKIP_MS, playing)} aria-label={t.experiences.player.back10} title={t.experiences.player.back10Short} className={iconButton} disabled={!!error}>
          <RotateCcw className="size-4" />
        </button>
        <button
          type="button"
          onClick={toggle}
          disabled={!!error}
          aria-label={playing ? t.experiences.player.pause : t.experiences.player.play}
          className="grid size-10 shrink-0 cursor-pointer place-items-center rounded-full bg-gradient-to-br from-brand-violet to-brand-cyan text-white shadow-[0_8px_20px_-8px_var(--brand-violet)] outline-none transition-transform hover:scale-[1.05] focus-visible:ring-2 focus-visible:ring-ring active:scale-95 disabled:opacity-50"
        >
          {playing ? <Pause className="size-[18px]" fill="currentColor" /> : <Play className="ml-0.5 size-[18px]" fill="currentColor" />}
        </button>
        <button type="button" onClick={() => seek(current + SKIP_MS, playing)} aria-label={t.experiences.player.forward10} title={t.experiences.player.forward10Short} className={iconButton} disabled={!!error}>
          <RotateCw className="size-4" />
        </button>

        <div className="mx-2 flex min-w-0 flex-1 flex-col gap-1 max-md:order-first max-md:mx-0 max-md:basis-full">
          <div
            ref={track}
            role="slider"
            tabIndex={0}
            aria-label={t.experiences.player.position}
            aria-valuemin={0}
            aria-valuemax={Math.round(total / 1000)}
            aria-valuenow={Math.round(current / 1000)}
            aria-valuetext={formatClock(current)}
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              setDragging(true);
              seek(positionAt(e.clientX));
            }}
            onPointerMove={(e) => {
              const ms = positionAt(e.clientX);
              setHover(ms);
              if (dragging) seek(ms);
            }}
            onPointerUp={(e) => {
              e.currentTarget.releasePointerCapture(e.pointerId);
              setDragging(false);
            }}
            onPointerLeave={() => !dragging && setHover(null)}
            className="group/track relative h-9 cursor-pointer touch-none rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <div className="absolute inset-x-0 top-1/2 h-5 -translate-y-1/2 overflow-hidden rounded-md bg-foreground/[0.06]">
              <div className="absolute inset-0 opacity-45">{blocks}</div>
              <div className="absolute inset-0 opacity-95" style={{ clipPath: `inset(0 ${100 - progress}% 0 0)` }}>
                {blocks}
              </div>
              <span className="absolute inset-y-0 left-0 bg-foreground/[0.06]" style={{ width: `${progress}%` }} />
            </div>
            {hover !== null && (
              <>
                <span className="pointer-events-none absolute inset-y-1 w-px bg-foreground/40" style={{ left: `${(hover / total) * 100}%` }} />
                <span className="pointer-events-none absolute -top-6 -translate-x-1/2 rounded-md bg-popover px-1.5 py-0.5 font-mono text-[11px] tabular-nums text-foreground shadow ring-1 ring-border" style={{ left: `${(hover / total) * 100}%` }}>
                  {formatClock(hover)}
                </span>
              </>
            )}
            <span className="pointer-events-none absolute inset-y-0 w-[2px] -translate-x-1/2 rounded-full bg-white shadow-[0_0_10px_rgba(255,255,255,0.7)]" style={{ left: `${progress}%` }}>
              <span className="absolute -top-0.5 left-1/2 size-2.5 -translate-x-1/2 rounded-full bg-white shadow-[0_0_8px_rgba(255,255,255,0.8)]" />
            </span>
          </div>
        </div>

        <span className="shrink-0 font-mono text-[12px] whitespace-nowrap tabular-nums text-muted-foreground max-md:ml-auto">
          <span className="text-foreground">{formatClock(current)}</span> / {formatClock(total)}
        </span>
        <button
          type="button"
          onClick={() => setSpeedIndex((i) => (i + 1) % SPEEDS.length)}
          aria-label={t.experiences.player.speedAria(speedText)}
          title={t.experiences.player.speed}
          className="ml-1 inline-flex h-8 shrink-0 cursor-pointer items-center gap-1 rounded-full px-2.5 font-mono text-[12px] tabular-nums text-muted-foreground ring-1 ring-inset ring-border outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Gauge className="size-3.5" /> {speedText}×
        </button>
      </div>
      {error && (
        <p className="mt-2 flex items-center gap-2 text-[12px] text-destructive">
          <AlertTriangle className="size-3.5 shrink-0" /> {error}
        </p>
      )}
    </div>
  );
});
