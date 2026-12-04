import { useEffect, useRef, useState } from "react";
import { Pause, Play } from "lucide-react";

import { convertFileSrc, type SynthesisSegment } from "@/lib/api";
import { formatClock } from "@/lib/format";
import { isPreview } from "@/lib/preview-flag";
import { t } from "@/i18n";
import { createDetachedAudio } from "@/components/clone/exclusive-audio";
import { Button } from "@/components/ui/button";
import { Text } from "@/components/ui/typography";

export function LiveSegmentsPlayer({ segments, generating }: { segments: SynthesisSegment[]; generating: boolean }) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [listening, setListening] = useState(false);
  const [position, setPosition] = useState(0);
  const [waiting, setWaiting] = useState(false);

  useEffect(() => {
    const { audio, release } = createDetachedAudio();
    audioRef.current = audio;
    const paused = () => {
      if (!audio.ended) setListening(false);
    };
    audio.addEventListener("pause", paused);
    return () => {
      audio.removeEventListener("pause", paused);
      audioRef.current = null;
      release();
    };
  }, []);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio || !listening) return;
    const segment = segments[position];
    if (!segment) {
      setWaiting(generating);
      if (!generating) setListening(false);
      return;
    }
    setWaiting(false);
    if (audio.dataset.segment !== String(segment.index)) {
      audio.dataset.segment = String(segment.index);
      audio.src = convertFileSrc(segment.path);
    }
    const next = () => setPosition((p) => p + 1);
    audio.addEventListener("ended", next, { once: true });
    void audio.play().catch(() => setListening(false));
    return () => audio.removeEventListener("ended", next);
  }, [listening, position, segments, generating]);

  if (isPreview || segments.length === 0 || (!generating && !listening)) return null;
  const total = segments[segments.length - 1]?.total ?? segments.length;
  const readyMs = segments.reduce((sum, s) => sum + s.durationMs, 0);

  function toggle() {
    if (listening) {
      audioRef.current?.pause();
      setListening(false);
      setWaiting(false);
      return;
    }
    if (position >= segments.length && !generating) setPosition(0);
    setListening(true);
  }

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-brand-violet/[0.07] px-3 py-2.5 ring-1 ring-inset ring-brand-violet/30">
      <Text variant="small" className="text-foreground/90 tabular-nums" aria-live="polite">
        {listening
          ? waiting
            ? t.voice.live.partDone(position)
            : t.voice.live.playing(position + 1, segments.length, total)
          : t.voice.live.ready(segments.length, total, formatClock(readyMs))}
      </Text>
      <Button variant="secondary" size="sm" onClick={toggle}>
        {listening ? <Pause className="fill-current" /> : <Play className="fill-current" />}
        {listening ? t.voice.live.pause : position > 0 && position < segments.length ? t.voice.live.resume : t.voice.live.listen}
      </Button>
    </div>
  );
}
