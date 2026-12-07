import { useEffect, useState } from "react";
import { PersonStanding } from "lucide-react";

import type { BodyStatus } from "@/lib/api";
import { formatBytes, formatClock } from "@/lib/format";
import type { BodyInstall } from "@/lib/use-body-install";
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
  return (t.body.installStages as Record<string, string>)[stage] ?? t.body.installFallback;
}

export function BodyInstallCard({ status, install }: { status: BodyStatus; install: BodyInstall }) {
  const p = install.progress;
  const stage = p?.stage ?? "download";
  const total = p?.totalBytes || status.expectedBytes;
  const done = p?.downloadedBytes ?? status.downloadedBytes;
  const downloading = stage === "download";
  const elapsed = useSince(install.active && !downloading ? install.stageStartedAt : null);
  return (
    <InstallCard
      icon={<PersonStanding className="size-5" />}
      title={t.body.install.title}
      body={t.body.install.body(formatBytes(status.expectedBytes))}
      active={install.active}
      percent={downloading ? (total > 0 ? Math.min(100, (done / total) * 100) : 0) : null}
      stageLabel={p ? stageLabel(stage) : t.body.install.connecting}
      detail={downloading ? transferDetail(done, total, install.stats, t.body.install.speed) : t.body.install.elapsed(formatClock(elapsed))}
      actionLabel={status.downloadedBytes > 0 ? t.body.install.resume : t.body.install.start}
      retryLabel={t.common.retry}
      onStart={install.start}
      startDisabled={!status.engineAvailable || !status.supported}
      notice={
        (!status.engineAvailable || !status.supported) && (
          <Alert tone="destructive" className="relative mt-4">
            {status.supported ? t.body.install.engineMissing : t.body.install.unsupported}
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
