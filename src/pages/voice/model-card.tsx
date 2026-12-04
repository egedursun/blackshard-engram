import { AudioLines } from "lucide-react";

import type { VoiceModelStatus } from "@/lib/api";
import { formatBytes } from "@/lib/format";
import type { VoiceModelDownload } from "@/lib/use-voice-model";
import { t } from "@/i18n";
import { InstallCard, transferDetail } from "@/components/clone/install-card";

export function ModelCard({ status, download }: { status: VoiceModelStatus; download: VoiceModelDownload }) {
  const total = download.progress?.totalBytes || status.expectedBytes;
  const done = download.progress?.downloadedBytes ?? status.downloadedBytes;
  const percent = total > 0 ? Math.min(100, (done / total) * 100) : 0;
  return (
    <InstallCard
      icon={<AudioLines className="size-5" />}
      title={t.voice.model.title}
      body={t.voice.model.body(formatBytes(status.expectedBytes))}
      active={download.active}
      percent={percent}
      stageLabel={download.progress ? t.voice.model.downloading : t.voice.model.connecting}
      detail={transferDetail(done, total, download.stats, t.voice.model.speed)}
      actionLabel={status.downloadedBytes > 0 ? t.voice.model.resume : t.voice.model.download}
      retryLabel={t.common.retry}
      onStart={download.start}
      error={download.error}
      onDismissError={download.dismissError}
      paused={!download.active && status.downloadedBytes > 0}
      downloaded={status.downloadedBytes}
      stopping={download.stopping}
      onPause={download.pause}
      onCancel={download.cancel}
      space={{ required: status.requiredBytes, free: status.freeBytes }}
    />
  );
}
