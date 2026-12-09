import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";

import { t } from "@/i18n";
import { Button } from "@/components/ui/button";
import { InlineError } from "@/components/ui/inline-error";
import { Text } from "@/components/ui/typography";

export const CHUNK_CHARS = 240;
const SECONDS_PER_CHUNK = 15;
const TICK_MS = 250;

export function chunkCount(chars: number): number {
  return Math.max(1, Math.ceil(chars / (CHUNK_CHARS * 0.85)));
}

export function estimateSeconds(chars: number): number {
  return chunkCount(chars) * SECONDS_PER_CHUNK;
}

export function formatEta(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  return t.voice.eta(Math.floor(s / 60), s % 60);
}

export interface ChunkProgress {
  done: number;
  total: number;
  at: number;
}

export function SynthesisProgress({
  startedAt,
  chars,
  chunk,
  cancelling,
  cancelError,
  onCancel,
}: {
  startedAt: number;
  chars: number;
  chunk: ChunkProgress | null;
  cancelling: boolean;
  cancelError: string | null;
  onCancel: () => void;
}) {
  const [now, setNow] = useState(Date.now);

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), TICK_MS);
    return () => window.clearInterval(id);
  }, []);

  const elapsedMs = Math.max(0, now - startedAt);
  const totalChunks = chunk?.total ?? chunkCount(chars);
  const doneChunks = chunk?.done ?? 0;
  const perChunkMs = doneChunks > 0 && chunk ? (chunk.at - startedAt) / doneChunks : SECONDS_PER_CHUNK * 1000;
  const sinceLastMs = chunk && doneChunks > 0 ? now - chunk.at : elapsedMs;
  const withinChunk = Math.min(0.95, sinceLastMs / Math.max(1, perChunkMs));
  const percent = Math.min(98, ((doneChunks + withinChunk) / Math.max(1, totalChunks)) * 100);
  const remainingSeconds = Math.max(0, ((totalChunks - doneChunks) * perChunkMs - sinceLastMs) / 1000);

  return (
    <div className="space-y-2.5 rounded-xl bg-background/40 p-4 ring-1 ring-inset ring-border/70" aria-live="polite">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <Text variant="small" className="flex min-w-0 items-center gap-2 text-foreground">
          <Loader2 className="size-4 shrink-0 animate-spin text-brand-cyan" />
          {totalChunks > 1 ? t.voice.tryIt.generatingPart(Math.min(doneChunks + 1, totalChunks), totalChunks) : t.voice.tryIt.generating}
        </Text>
        <div className="ml-auto flex items-center gap-3">
          <span className="font-mono text-[12px] whitespace-nowrap text-muted-foreground tabular-nums">
            {t.voice.tryIt.timing(formatEta(elapsedMs / 1000), formatEta(remainingSeconds))}
          </span>
          <Button variant="ghost" size="sm" onClick={onCancel} disabled={cancelling}>
            {cancelling ? <Loader2 className="animate-spin" /> : null}
            {t.voice.tryIt.cancel}
          </Button>
        </div>
      </div>
      <InlineError message={cancelError} className="justify-end text-right" />
      <div className="h-1.5 overflow-hidden rounded-full bg-foreground/[0.07]">
        <div className="h-full rounded-full bg-gradient-to-r from-brand-violet to-brand-cyan transition-[width] duration-300" style={{ width: `${percent}%` }} />
      </div>
    </div>
  );
}
