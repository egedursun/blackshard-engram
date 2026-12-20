import { useEffect, useMemo, useState } from "react";
import { FileAudio, Loader2, Mic, Save, Square, Trash2, Wand2 } from "lucide-react";

import { t } from "@/i18n";
import { formatClock, formatPercent, formatSpeed } from "@/lib/format";
import { MAX_DURATION_MS_CLIENT } from "@/lib/constants";
import { peaksFromSamples } from "@/lib/peaks";
import type { EntryAdapter, EntryRecord } from "@/lib/entries";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Section } from "@/components/ui/section";
import { MetricChip } from "@/components/ui/stat";
import { Text } from "@/components/ui/typography";
import { PeakWave } from "@/components/peak-wave";
import { RecordingPlayer } from "@/components/recording-player";
import { RingProgress } from "@/components/icons";

export type Phase = "idle" | "starting" | "recording" | "stopping" | "review" | "saving" | "importing" | "transcribing" | "working";

const LIVE_BARS = 120;

const MIC_BUTTON =
  "grid shrink-0 cursor-pointer place-items-center rounded-full bg-gradient-to-br from-brand-violet to-brand-cyan text-white transition-transform outline-none hover:scale-[1.04] focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-background active:scale-95 disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:scale-100";

function TranscriptionProgress({ percent, startedAt }: { percent: number; startedAt: number }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(id);
  }, []);
  const elapsed = Math.max(0, now - startedAt);
  return (
    <div className="flex items-center justify-between gap-6 py-2">
      <div className="min-w-0 space-y-1.5">
        <Text variant="h3">{t.questions.entry.transcribing.title}</Text>
        <Text variant="small">{t.questions.entry.transcribing.body}</Text>
        <Text variant="caption" className="font-mono tabular-nums">
          {t.questions.entry.transcribing.elapsed(formatClock(elapsed))}
        </Text>
      </div>
      <RingProgress value={percent} size={72} stroke={5} className="shrink-0">
        <span className="font-mono text-[15px] font-semibold tabular-nums text-foreground">{formatPercent(percent)}</span>
      </RingProgress>
    </div>
  );
}

function LiveRecording({ elapsedMs, wave, stopping, onStop, onCancel }: { elapsedMs: number; wave: number[]; stopping: boolean; onStop: () => void; onCancel: () => void }) {
  const peaks = useMemo(() => {
    const scale = Math.max(0.2, wave.reduce((m, v) => Math.max(m, v), 0));
    const padded = new Array<number>(Math.max(0, LIVE_BARS - wave.length)).fill(0);
    return [...padded, ...wave.map((v) => Math.min(1, v / scale))];
  }, [wave]);
  const percent = Math.min(100, (elapsedMs / MAX_DURATION_MS_CLIENT) * 100);

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-5">
        <RingProgress value={percent} size={76} stroke={5} className="shrink-0">
          <span className="grid size-12 place-items-center rounded-full bg-gradient-to-br from-destructive to-brand-pink text-white shadow-[0_0_24px_-4px_var(--destructive)]">
            <Mic className="size-5" />
          </span>
        </RingProgress>
        <div className="min-w-0 flex-1 space-y-3">
          <div className="flex items-baseline gap-2 font-mono tabular-nums" role="timer" aria-live="off">
            <span className="text-[32px] leading-none font-semibold tracking-tight">{formatClock(elapsedMs)}</span>
            <span className="text-[14px] text-muted-foreground">/ {formatClock(MAX_DURATION_MS_CLIENT)}</span>
          </div>
          <Progress value={percent} className="h-1" />
        </div>
      </div>
      <PeakWave peaks={peaks} progress={1} label={t.questions.entry.record.liveWave} className="h-16" />
      <div className="flex items-center gap-2">
        <Button onClick={onStop} disabled={stopping}>
          {stopping ? <Loader2 className="animate-spin" /> : <Square className="fill-current" />} {t.questions.entry.record.stop}
        </Button>
        <Button variant="ghost" onClick={onCancel} disabled={stopping}>
          {t.questions.entry.record.cancel}
        </Button>
      </div>
    </div>
  );
}

function Pending({ samples, durationMs, autoTranscribe, note, onDiscard, onCommit }: { samples: Float32Array; durationMs: number; autoTranscribe: boolean; note: string | null; onDiscard: () => void; onCommit: () => void }) {
  const peaks = useMemo(() => peaksFromSamples(samples, 160), [samples]);
  return (
    <div className="space-y-5">
      <PeakWave peaks={peaks} progress={0} label={t.questions.entry.review.wave} className="h-16" />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <MetricChip label={t.questions.entry.review.newRecording} value={formatClock(durationMs)} />
        <div className="ml-auto flex gap-2">
          <Button variant="ghost" size="sm" onClick={onDiscard}>
            <Trash2 /> {t.questions.entry.review.discard}
          </Button>
          <Button size="sm" onClick={onCommit}>
            {autoTranscribe ? <Wand2 /> : <Save />}
            {autoTranscribe ? t.questions.entry.review.saveAndTranscribe : t.questions.entry.review.saveAudio}
          </Button>
        </div>
      </div>
      {note && <Text variant="caption">{note}</Text>}
    </div>
  );
}

function Working({ label }: { label: string }) {
  return (
    <div className="flex items-center gap-3 py-4 text-muted-foreground" role="status">
      <Loader2 className="size-5 animate-spin text-brand-cyan" />
      <Text variant="body">{label}</Text>
    </div>
  );
}

interface Props<T extends EntryRecord> {
  title: string;
  description: string;
  phase: Phase;
  busy: boolean;
  entry: T | undefined;
  adapter: EntryAdapter<T>;
  audioVersion: number;
  modelReady: boolean;
  elapsedMs: number;
  wave: number[];
  pending: { samples: Float32Array; durationMs: number } | null;
  autoTranscribe: boolean;
  reviewNote: string | null;
  progress: { percent: number; startedAt: number };
  onStart: () => void;
  onStop: () => void;
  onCancel: () => void;
  onDiscard: () => void;
  onCommit: () => void;
  onRemoveAudio: () => void;
  onRerecord: () => void;
  onTranscribe: () => void;
  onImport: () => void;
  compact?: boolean;
}

export function AudioSection<T extends EntryRecord>({
  title,
  description,
  phase,
  busy,
  entry,
  adapter,
  audioVersion,
  modelReady,
  elapsedMs,
  wave,
  pending,
  autoTranscribe,
  reviewNote,
  progress,
  onStart,
  onStop,
  onCancel,
  onDiscard,
  onCommit,
  onRemoveAudio,
  onRerecord,
  onTranscribe,
  onImport,
  compact = false,
}: Props<T>) {
  const hasAudio = entry?.hasAudio ?? false;
  const hasText = entry?.rawText != null;
  const recordedMs = entry?.durationMs ?? 0;
  const transcriptionMs = entry?.transcriptionMs ?? null;
  const settled = phase === "idle" || phase === "working";

  return (
    <Section
      title={title}
      description={description}
      actions={
        hasAudio && phase === "idle" ? (
          <Badge variant="cyan" className="font-mono tabular-nums">
            {formatClock(recordedMs)}
          </Badge>
        ) : undefined
      }
    >
      {phase === "idle" && !hasAudio && !hasText && !compact && (
        <div className="flex flex-col items-center gap-5 py-6 text-center">
          <button
            type="button"
            onClick={onStart}
            disabled={busy}
            aria-label={t.questions.entry.record.start}
            className={`${MIC_BUTTON} size-20 shadow-[0_18px_40px_-12px_var(--brand-violet)] duration-200 focus-visible:ring-offset-4`}
          >
            <Mic className="size-8" />
          </button>
          <div className="space-y-1">
            <Text variant="h3">{t.questions.entry.record.start}</Text>
            <Text variant="small">{t.questions.entry.record.startHint}</Text>
          </div>
          <Button variant="ghost" size="sm" onClick={onImport} disabled={busy} title={t.questions.entry.importing.audioHint} className="text-muted-foreground hover:text-foreground">
            <FileAudio /> {t.questions.entry.importing.audio}
          </Button>
        </div>
      )}

      {phase === "idle" && !hasAudio && (hasText || compact) && (
        <div className="flex flex-wrap items-center gap-4 rounded-xl border border-border/70 bg-background/40 px-4 py-3.5">
          <button
            type="button"
            onClick={onStart}
            disabled={busy}
            aria-label={hasText ? t.questions.entry.record.add : t.questions.entry.record.start}
            className={`${MIC_BUTTON} size-11 shadow-[0_10px_24px_-10px_var(--brand-violet)] focus-visible:ring-offset-2`}
          >
            <Mic className="size-5" />
          </button>
          <div className="min-w-[12rem] flex-1 space-y-0.5">
            <Text variant="body" className="font-medium text-foreground">
              {hasText ? t.questions.entry.record.add : t.questions.entry.record.start}
            </Text>
            <Text variant="small">{hasText ? t.questions.entry.record.addHint : t.questions.entry.record.startHint}</Text>
          </div>
          <Button variant="outline" size="sm" onClick={onImport} disabled={busy} title={t.questions.entry.importing.audioHint} className="shrink-0 max-md:basis-full">
            <FileAudio /> {t.questions.entry.importing.audio}
          </Button>
        </div>
      )}

      {phase === "starting" && <Working label={t.questions.entry.record.preparing} />}

      {(phase === "recording" || phase === "stopping") && (
        <LiveRecording elapsedMs={elapsedMs} wave={wave} stopping={phase === "stopping"} onStop={onStop} onCancel={onCancel} />
      )}

      {phase === "review" && pending && (
        <Pending samples={pending.samples} durationMs={pending.durationMs} autoTranscribe={autoTranscribe} note={reviewNote} onDiscard={onDiscard} onCommit={onCommit} />
      )}

      {phase === "saving" && <Working label={t.questions.entry.record.saving} />}

      {phase === "importing" && <Working label={t.questions.entry.importing.decoding} />}

      {phase === "transcribing" && <TranscriptionProgress percent={progress.percent} startedAt={progress.startedAt} />}

      {settled && hasAudio && (
        <div className="space-y-5">
          <RecordingPlayer adapter={adapter} version={audioVersion} />
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-2">
              <MetricChip label={t.questions.entry.audio.duration} value={formatClock(recordedMs)} />
              {hasText && transcriptionMs !== null && (
                <MetricChip label={t.questions.entry.audio.speed} value={formatSpeed(recordedMs, transcriptionMs)} />
              )}
            </div>
            <div className="ml-auto flex flex-wrap items-center justify-end gap-2 max-md:ml-0 max-md:grid max-md:w-full max-md:grid-cols-2 max-md:[&>button]:min-h-10 max-md:[&>button]:h-auto max-md:[&>button]:w-full max-md:[&>button]:justify-center max-md:[&>button]:py-2 max-md:[&>button]:text-center max-md:[&>button]:leading-tight max-md:[&>button]:whitespace-normal">
              <Button variant="ghost" size="sm" onClick={onRemoveAudio} disabled={busy} className="hover:text-destructive max-md:order-4">
                <Trash2 /> {t.questions.entry.audio.remove}
              </Button>
              <Button variant="outline" size="sm" onClick={onImport} disabled={busy} title={t.questions.entry.importing.audioHint} className="max-md:order-3">
                <FileAudio /> {t.questions.entry.importing.audio}
              </Button>
              <Button variant="outline" size="sm" onClick={onRerecord} disabled={busy} className="max-md:order-2">
                <Mic /> {t.questions.entry.audio.rerecord}
              </Button>
              <Button variant={hasText ? "outline" : "default"} size="sm" onClick={onTranscribe} disabled={!modelReady || busy} className="max-md:order-1">
                <Wand2 /> {hasText ? t.questions.entry.audio.retranscribe : t.questions.entry.audio.transcribe}
              </Button>
            </div>
          </div>
          {!modelReady && <Text variant="caption">{t.questions.entry.audio.needModel}</Text>}
        </div>
      )}
    </Section>
  );
}
