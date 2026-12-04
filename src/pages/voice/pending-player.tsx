import { useEffect, useMemo, useRef, useState } from "react";
import { Pause, Play } from "lucide-react";

import { SAMPLE_RATE } from "@/lib/constants";
import { formatClock } from "@/lib/format";
import { peaksFromSamples } from "@/lib/peaks";
import { encodeWav } from "@/lib/wav";
import { t } from "@/i18n";
import { PeakWave } from "@/components/peak-wave";

export function PendingPlayer({ samples }: { samples: Float32Array }) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [progress, setProgress] = useState(0);
  const url = useMemo(() => URL.createObjectURL(encodeWav(samples, SAMPLE_RATE)), [samples]);
  const peaks = useMemo(() => peaksFromSamples(samples, 160), [samples]);
  const durationMs = (samples.length * 1000) / SAMPLE_RATE;

  useEffect(() => () => URL.revokeObjectURL(url), [url]);

  function toggle() {
    const el = audioRef.current;
    if (!el) return;
    if (el.paused) void el.play().catch(() => setPlaying(false));
    else el.pause();
  }

  return (
    <div className="space-y-3">
      <PeakWave
        peaks={peaks}
        progress={progress}
        onSeek={(f) => {
          const el = audioRef.current;
          if (el && el.duration) el.currentTime = f * el.duration;
        }}
        label={t.voice.player.waveLabel}
        className="h-14"
      />
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={toggle}
          aria-label={playing ? t.voice.player.pause : t.voice.player.play}
          className="grid size-9 shrink-0 cursor-pointer place-items-center rounded-full bg-foreground/[0.08] text-foreground outline-none transition-colors hover:bg-foreground/[0.14] focus-visible:ring-2 focus-visible:ring-ring"
        >
          {playing ? <Pause className="size-4 fill-current" /> : <Play className="ml-0.5 size-4 fill-current" />}
        </button>
        <span className="font-mono text-[12px] text-muted-foreground tabular-nums">{formatClock(durationMs)}</span>
      </div>
      <audio
        ref={audioRef}
        src={url}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => {
          setPlaying(false);
          setProgress(0);
        }}
        onTimeUpdate={(e) => {
          const el = e.currentTarget;
          setProgress(el.duration ? el.currentTime / el.duration : 0);
        }}
      />
    </div>
  );
}
