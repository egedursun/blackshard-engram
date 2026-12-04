import { useMemo } from "react";
import { ChevronDown, Play, Trash2 } from "lucide-react";

import { api, type VoiceSample } from "@/lib/api";
import { t } from "@/i18n";
import { RecordingPlayer } from "@/components/recording-player";
import { VoiceSampleList } from "@/components/voice-sample-list";
import { Button } from "@/components/ui/button";
import { Text } from "@/components/ui/typography";

function SampleDetail({ sample, onDelete }: { sample: VoiceSample; onDelete: () => void }) {
  const adapter = useMemo(
    () => ({ recordingFile: async () => sample.path || null, peaks: (bins: number) => api.voiceAudioPeaks(sample.id, bins) }),
    [sample.id, sample.path],
  );
  return (
    <div className="space-y-3 rounded-xl bg-background/40 p-4 ring-1 ring-inset ring-border/70">
      <p className="max-h-48 overflow-y-auto text-[14px] leading-6 break-words whitespace-pre-line text-foreground scrollbar-thin">{sample.text}</p>
      <RecordingPlayer adapter={adapter} version={sample.createdAt} />
      <div className="flex items-center justify-between gap-3">
        <Text variant="caption">{t.voice.sample.synthetic}</Text>
        <Button variant="ghost" size="sm" onClick={onDelete} className="hover:text-destructive">
          <Trash2 /> {t.common.delete}
        </Button>
      </div>
    </div>
  );
}

export function ClipList({
  samples,
  emptyText,
  openId,
  onOpenChange,
  highlightId,
  onDelete,
}: {
  samples: VoiceSample[];
  emptyText: string;
  openId: string | null;
  onOpenChange: (id: string | null) => void;
  highlightId: string | null;
  onDelete: (sample: VoiceSample) => void;
}) {
  return (
    <VoiceSampleList
      samples={samples}
      pageSize={10}
      height="h-[30rem]"
      emptyText={emptyText}
      highlightId={openId ?? highlightId}
      trailing={(s) => {
        const open = openId === s.id;
        return (
          <Button variant={open ? "secondary" : "ghost"} size="sm" onClick={() => onOpenChange(open ? null : s.id)} aria-expanded={open}>
            {open ? <ChevronDown className="rotate-180" /> : <Play className="fill-current" />}
            {open ? t.voice.clips.close : t.voice.clips.listen}
          </Button>
        );
      }}
      expanded={(s) => (openId === s.id ? <SampleDetail sample={s} onDelete={() => onDelete(s)} /> : null)}
    />
  );
}
