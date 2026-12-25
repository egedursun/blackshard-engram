import { useEffect, useRef, useState } from "react";
import { Pause, Play, RotateCcw, RotateCw } from "lucide-react";

import { fileUrl, toBackendError } from "@/lib/api";
import type { EntryAdapter } from "@/lib/entries";
import { formatClock } from "@/lib/format";
import { isPreview } from "@/lib/preview-flag";
import { cn, prefs } from "@/lib/utils";
import { locale, t } from "@/i18n";
import { PeakWave } from "@/components/peak-wave";
import { useExclusive } from "@/components/media-player";
import { Text } from "@/components/ui/typography";

const SPEEDS = [0.75, 1, 1.25, 1.5, 2] as const;
const SKIP_SECONDS = 10;
const SPEED_KEY = "blackshard.playbackSpeed";
const WAVE_BINS = 160;

interface Props {
  adapter: Pick<EntryAdapter<never>, "recordingFile" | "peaks">;
  version: number;
  autoPlay?: boolean;
}

export function RecordingPlayer({ adapter, version, autoPlay = false }: Props) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const announce = useExclusive(audioRef);
  const [src, setSrc] = useState<string | null>(null);
  const [peaks, setPeaks] = useState<number[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const [current, setCurrent] = useState(0);
  const [duration, setDuration] = useState(0);
  const [speedIndex, setSpeedIndex] = useState(() => {
    const saved = Number(prefs.get(SPEED_KEY));
    const index = SPEEDS.indexOf(saved as (typeof SPEEDS)[number]);
    return index === -1 ? 1 : index;
  });

  useEffect(() => {
    let cancelled = false;
    setSrc(null);
    setPeaks([]);
    setError(null);
    setPlaying(false);
    setCurrent(0);
    setDuration(0);
    if (isPreview) {
      setPeaks(Array.from({ length: WAVE_BINS }, (_, i) => 0.18 + 0.75 * Math.abs(Math.sin(i * 0.37) * Math.cos(i * 0.11))));
      setDuration(45);
      return;
    }
    Promise.all([adapter.recordingFile(), adapter.peaks(WAVE_BINS)])
      .then(([path, wave]) => {
        if (cancelled) return;
        if (!path) {
          setError(t.questions.player.notFound);
          return;
        }
        setSrc(`${fileUrl(path)}?v=${version}`);
        setPeaks(wave);
      })
      .catch((err) => {
        if (!cancelled) setError(toBackendError(err).message);
      });
    return () => {
      cancelled = true;
    };
  }, [adapter, version]);

  useEffect(() => {
    if (audioRef.current) audioRef.current.playbackRate = SPEEDS[speedIndex];
  }, [speedIndex, src]);

  useEffect(() => {
    if (autoPlay && src) void audioRef.current?.play().catch(() => undefined);
  }, [autoPlay, src]);

  function toggle() {
    const el = audioRef.current;
    if (!el || !src) return;
    if (el.paused) void el.play().catch(() => setError(t.questions.player.playFailed));
    else el.pause();
  }

  function seekTo(seconds: number) {
    const el = audioRef.current;
    if (!el || !src) return;
    const max = el.duration || duration || 0;
    const next = Math.min(Math.max(0, seconds), max);
    el.currentTime = next;
    setCurrent(next);
  }

  function seekFraction(fraction: number) {
    seekTo(fraction * duration);
  }

  function cycleSpeed() {
    setSpeedIndex((i) => {
      const next = (i + 1) % SPEEDS.length;
      prefs.set(SPEED_KEY, String(SPEEDS[next]));
      return next;
    });
  }

  const progress = duration > 0 ? current / duration : 0;
  const controlBtn =
    "grid size-8 shrink-0 cursor-pointer place-items-center rounded-lg text-muted-foreground outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-40 hidden @[20rem]:grid @[26rem]:size-9";

  return (
    <div className="@container min-w-0 space-y-4">
      {peaks.length > 0 ? (
        <PeakWave
          peaks={peaks}
          progress={progress}
          onSeek={duration > 0 ? seekFraction : undefined}
          label={t.questions.player.wave}
        />
      ) : (
        <div className="h-16 w-full" aria-hidden="true" />
      )}

      <div className="flex min-w-0 items-center gap-2 @[26rem]:gap-3">
        <button type="button" onClick={() => seekTo(current - SKIP_SECONDS)} disabled={!src} aria-label={t.questions.player.back(SKIP_SECONDS)} className={controlBtn}>
          <RotateCcw className="size-4" />
        </button>
        <button
          type="button"
          onClick={toggle}
          disabled={!src}
          aria-label={playing ? t.questions.player.pause : t.questions.player.play}
          className="grid size-10 shrink-0 cursor-pointer place-items-center rounded-full bg-gradient-to-br from-primary-from to-primary-to text-primary-foreground shadow-[0_10px_24px_-12px_var(--brand-violet)] outline-none transition-transform hover:scale-[1.04] focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-40 @[26rem]:size-11"
        >
          {playing ? <Pause className="size-4 fill-current" /> : <Play className="ml-0.5 size-4 fill-current" />}
        </button>
        <button type="button" onClick={() => seekTo(current + SKIP_SECONDS)} disabled={!src} aria-label={t.questions.player.forward(SKIP_SECONDS)} className={controlBtn}>
          <RotateCw className="size-4" />
        </button>

        <div className="flex min-w-0 flex-1 items-center justify-center gap-1 px-1 text-[11.5px] whitespace-nowrap tabular-nums text-muted-foreground @[26rem]:justify-between @[26rem]:text-[12px]">
          <span className="text-foreground/90">{formatClock(current * 1000)}</span>
          <span className="@[26rem]:hidden" aria-hidden="true">/</span>
          <span>{formatClock(duration * 1000)}</span>
        </div>

        <button
          type="button"
          onClick={cycleSpeed}
          disabled={!src}
          aria-label={t.questions.player.speedValue(SPEEDS[speedIndex].toLocaleString(locale()))}
          title={t.questions.player.speed}
          className={cn(
            "h-8 min-w-[46px] shrink-0 cursor-pointer rounded-lg px-2 text-[12px] tabular-nums outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-40 @[26rem]:h-9 @[26rem]:min-w-[56px] @[26rem]:px-2.5 @[26rem]:text-[12.5px]",
            speedIndex === 1
              ? "bg-transparent text-foreground/85 ring-1 ring-inset ring-border hover:bg-accent/60 hover:text-foreground"
              : "bg-brand-violet/15 text-brand-lavender ring-1 ring-inset ring-brand-violet/30",
          )}
        >
          {SPEEDS[speedIndex]}×
        </button>
      </div>

      {error && <Text variant="caption" className="text-destructive">{error}</Text>}

      {src && (
        <audio
          ref={audioRef}
          src={src}
          preload="metadata"
          onLoadedMetadata={(e) => {
            setDuration(e.currentTarget.duration || 0);
            e.currentTarget.playbackRate = SPEEDS[speedIndex];
          }}
          onTimeUpdate={(e) => setCurrent(e.currentTarget.currentTime)}
          onPlay={(e) => {
            setPlaying(true);
            announce(e.currentTarget);
          }}
          onPause={() => setPlaying(false)}
          onEnded={() => {
            setPlaying(false);
            setCurrent(0);
          }}
          onError={() => setError(t.questions.player.fileFailed)}
        />
      )}
    </div>
  );
}
