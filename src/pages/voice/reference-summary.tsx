import { useMemo } from "react";

import { api, type MemoryDto, type VoiceClone } from "@/lib/api";
import { formatClock, formatDateTime } from "@/lib/format";
import { memoryLabel } from "@/lib/memory-when";
import { t } from "@/i18n";
import { RecordingPlayer } from "@/components/recording-player";
import { Text } from "@/components/ui/typography";

const TRIM_TOLERANCE_MS = 300;

function sourceDescription(clone: VoiceClone, memories: MemoryDto[]): string {
  const memory = clone.sourceKind === "memory" ? memories.find((m) => m.id === clone.sourceKey) : undefined;
  const origin =
    clone.sourceKind === "recording"
      ? t.voice.source.recording
      : clone.sourceKind === "answer"
        ? t.voice.source.answer(clone.sourceKey ?? "")
        : t.voice.source.memory(memory ? memoryLabel(memory) : "");
  const trimmed = clone.sourceKind !== "recording" && clone.sourceDurationMs > clone.durationMs + TRIM_TOLERANCE_MS;
  const range = trimmed
    ? t.voice.source.range(formatClock(clone.clipStartMs), formatClock(clone.clipStartMs + clone.durationMs), formatClock(clone.sourceDurationMs))
    : formatClock(clone.durationMs);
  return `${origin} · ${range}`;
}

export function ReferenceSummary({ clone, memories }: { clone: VoiceClone; memories: MemoryDto[] }) {
  const adapter = useMemo(
    () => ({ recordingFile: async () => clone.path || null, peaks: (bins: number) => api.voiceAudioPeaks("reference", bins) }),
    [clone.path],
  );
  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <RecordingPlayer adapter={adapter} version={clone.createdAt} />
      <div className="min-w-0 space-y-3">
        <blockquote className="max-h-40 overflow-y-auto border-l-2 border-brand-violet/60 pl-4 text-[14.5px] leading-7 break-words text-foreground/90 scrollbar-thin">
          {clone.referenceText}
        </blockquote>
        <Text variant="caption">
          {sourceDescription(clone, memories)} · {formatDateTime(clone.createdAt)}
        </Text>
      </div>
    </div>
  );
}
