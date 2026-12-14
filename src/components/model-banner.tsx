import { Sparkles, Tags } from "lucide-react";

import { t } from "@/i18n";
import type { ModelStatus } from "@/lib/api";
import type { ModelDownload } from "@/lib/use-model-download";
import { InstallCard, transferDetail } from "@/components/clone/install-card";

const MB = 1024 * 1024;

export function ModelBanner({ status, download }: { status: ModelStatus; download: ModelDownload }) {
  const M = t.overview.model;
  const only = status.complete && !status.taggingReady;
  const from = only ? status.expectedBytes - status.taggingBytes : 0;
  const total = only ? status.taggingBytes : download.progress?.totalBytes || status.expectedBytes;
  const done = Math.max(0, (download.progress?.downloadedBytes ?? status.downloadedBytes) - from);
  const percent = total > 0 ? Math.min(100, (done / total) * 100) : 0;
  const started = status.downloadedBytes - from > 0;
  return (
    <InstallCard
      icon={only ? <Tags className="size-5" /> : <Sparkles className="size-5" />}
      title={only ? M.taggingTitle : M.title}
      body={only ? M.taggingBody(Math.round(status.taggingBytes / MB)) : M.body(Math.round(status.expectedBytes / MB))}
      active={download.active}
      percent={percent}
      stageLabel={download.progress ? t.overview.model.downloading : t.overview.model.connecting}
      detail={transferDetail(done, total, download.stats, t.overview.model.speed)}
      actionLabel={started ? M.resume : only ? M.downloadOne : M.download}
      retryLabel={t.common.retry}
      onStart={download.start}
      error={download.error}
      onDismissError={download.dismissError}
      paused={!download.active && started}
      downloaded={Math.max(0, status.downloadedBytes - from)}
      stopping={download.stopping}
      onPause={download.pause}
      onCancel={download.cancel}
      space={{ required: status.requiredBytes, free: status.freeBytes }}
    />
  );
}
