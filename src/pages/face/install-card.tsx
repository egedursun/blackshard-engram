import { useEffect, useState } from "react";
import { ScanFace } from "lucide-react";

import type { FaceStatus } from "@/lib/api";
import { formatBytes, formatClock } from "@/lib/format";
import type { FaceInstall } from "@/lib/use-face-install";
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
  return (t.face.installStages as Record<string, string>)[stage] ?? t.face.installFallback;
}

export function FaceInstallCard({ status, install }: { status: FaceStatus; install: FaceInstall }) {
  const p = install.progress;
  const stage = p?.stage ?? "download";
  const total = p?.totalBytes || status.expectedBytes;
  const done = p?.downloadedBytes ?? status.downloadedBytes;
  const downloading = stage === "download";
  const elapsed = useSince(install.active && !downloading ? install.stageStartedAt : null);
  return (
    <InstallCard
      icon={<ScanFace className="size-5" />}
      title={t.face.install.title}
      body={t.face.install.body(formatBytes(status.expectedBytes))}
      active={install.active}
      percent={downloading ? (total > 0 ? Math.min(100, (done / total) * 100) : 0) : null}
      stageLabel={p ? stageLabel(stage) : t.face.install.connecting}
      detail={downloading ? transferDetail(done, total, install.stats, t.face.install.speed) : t.face.install.elapsed(formatClock(elapsed))}
      actionLabel={status.downloadedBytes > 0 ? t.face.install.resume : t.face.install.start}
      retryLabel={t.common.retry}
      onStart={install.start}
      startDisabled={!status.engineAvailable}
      notice={
        !status.engineAvailable && (
          <Alert tone="destructive" className="relative mt-4">
            {t.face.install.engineMissing}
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
