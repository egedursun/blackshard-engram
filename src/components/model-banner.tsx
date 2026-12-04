import { Sparkles } from "lucide-react";

import { t } from "@/i18n";
import type { ModelStatus } from "@/lib/api";
import type { ModelDownload } from "@/lib/use-model-download";
import { InstallCard, transferDetail } from "@/components/clone/install-card";

const MB = 1024 * 1024;

export function ModelBanner({ status, download }: { status: ModelStatus; download: ModelDownload }) {
  const total = download.progress?.totalBytes || status.expectedBytes;
  const done = download.progress?.downloadedBytes ?? status.downloadedBytes;
  const percent = total > 0 ? Math.min(100, (done / total) * 100) : 0;
  return (
    <InstallCard
      icon={<Sparkles className="size-5" />}
      title={t.overview.model.title}
      body={t.overview.model.body(Math.round(status.expectedBytes / MB))}
      active={download.active}
      percent={percent}
      stageLabel={download.progress ? t.overview.model.downloading : t.overview.model.connecting}
      detail={transferDetail(done, total, download.stats, t.overview.model.speed)}
      actionLabel={status.downloadedBytes > 0 ? t.overview.model.resume : t.overview.model.download}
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
