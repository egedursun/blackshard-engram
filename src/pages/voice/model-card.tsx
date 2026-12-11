import { useEffect, useState } from "react";
import { AudioLines } from "lucide-react";

import type { VoiceModelStatus } from "@/lib/api";
import { formatBytes, formatClock } from "@/lib/format";
import type { VoiceModelInstall } from "@/lib/use-voice-model";
import { t } from "@/i18n";
import { InstallCard, transferDetail } from "@/components/clone/install-card";
import { Alert } from "@/components/ui/alert";

function useSince(startedAt: number | null): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (startedAt === null) return;
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [startedAt]);
  return startedAt === null ? 0 : Math.max(0, now - startedAt);
}

function stageLabel(stage: string): string {
  return (t.voice.model.stages as Record<string, string>)[stage] ?? t.voice.model.stageFallback;
}

export function ModelCard({ status, install }: { status: VoiceModelStatus; install: VoiceModelInstall }) {
  const p = install.progress;
  const stage = p?.stage ?? "download";
  const total = p?.totalBytes || status.expectedBytes;
  const done = p?.downloadedBytes ?? status.downloadedBytes;
  const downloading = stage === "download";
  const elapsed = useSince(install.active && !downloading ? install.stageStartedAt : null);
  return (
    <InstallCard
      icon={<AudioLines className="size-5" />}
      title={t.voice.model.title}
      body={t.voice.model.body(formatBytes(status.expectedBytes))}
      active={install.active}
      percent={downloading ? (total > 0 ? Math.min(100, (done / total) * 100) : 0) : null}
      stageLabel={p ? stageLabel(stage) : t.voice.model.connecting}
      detail={downloading ? transferDetail(done, total, install.stats, t.voice.model.speed) : t.voice.model.elapsed(formatClock(elapsed))}
      actionLabel={status.downloadedBytes > 0 ? t.voice.model.resume : t.voice.model.download}
      retryLabel={t.common.retry}
      onStart={install.start}
      startDisabled={!status.engineAvailable}
      notice={
        !status.engineAvailable && (
          <Alert tone="destructive" className="relative mt-4">
            {t.voice.model.runtimeMissing}
          </Alert>
        )
      }
      error={install.error}
      onDismissError={install.dismissError}
      paused={!install.active && status.downloadedBytes > 0}
      downloaded={status.downloadedBytes}
      stopping={install.stopping}
      onPause={install.pause}
      onCancel={install.cancel}
      space={{ required: status.requiredBytes, free: status.freeBytes }}
    />
  );
}
