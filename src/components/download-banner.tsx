import type { ReactNode } from "react";

import { t } from "@/i18n";
import { formatBytes } from "@/lib/format";
import type { DownloadProgress } from "@/lib/api";
import type { InstallTask } from "@/lib/use-install-task";
import { InstallCard, transferDetail } from "@/components/clone/install-card";

export interface DownloadBannerCopy {
  title: string;
  body: (size: string) => string;
  speed: (value: string) => string;
  downloading: string;
  connecting: string;
  resume: string;
  download: string;
}

export interface DownloadBannerStatus {
  downloadedBytes: number;
  expectedBytes: number;
  requiredBytes: number;
  freeBytes: number | null;
}

export function DownloadBanner({
  icon,
  copy,
  status,
  task,
}: {
  icon: ReactNode;
  copy: DownloadBannerCopy;
  status: DownloadBannerStatus;
  task: InstallTask<DownloadProgress>;
}) {
  const total = task.progress?.totalBytes || status.expectedBytes;
  const done = task.progress?.downloadedBytes ?? status.downloadedBytes;
  const percent = total > 0 ? Math.min(100, (done / total) * 100) : 0;
  return (
    <InstallCard
      icon={icon}
      title={copy.title}
      body={copy.body(formatBytes(status.expectedBytes))}
      active={task.active}
      percent={percent}
      stageLabel={task.progress ? copy.downloading : copy.connecting}
      detail={transferDetail(done, total, task.stats, copy.speed)}
      actionLabel={status.downloadedBytes > 0 ? copy.resume : copy.download}
      retryLabel={t.common.retry}
      onStart={task.start}
      error={task.error}
      onDismissError={task.dismissError}
      paused={!task.active && status.downloadedBytes > 0}
      downloaded={status.downloadedBytes}
      stopping={task.stopping}
      onPause={task.pause}
      onCancel={task.cancel}
      space={{ required: status.requiredBytes, free: status.freeBytes }}
    />
  );
}
