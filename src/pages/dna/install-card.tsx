import { useEffect, useState } from "react";
import { Dna } from "lucide-react";

import type { DnaStatus } from "@/lib/api";
import { formatBytes, formatClock } from "@/lib/format";
import type { DnaInstall } from "@/lib/use-dna-install";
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
  return (t.dna.installStages as Record<string, string>)[stage] ?? t.dna.installFallback;
}

export function DnaInstallCard({ status, install }: { status: DnaStatus; install: DnaInstall }) {
  const p = install.progress;
  const stage = p?.stage ?? "download";
  const total = p?.totalBytes || status.expectedBytes;
  const done = p?.downloadedBytes ?? status.downloadedBytes;
  const downloading = stage === "download";
  const elapsed = useSince(install.active && !downloading ? install.stageStartedAt : null);
  const dataPending = !status.dataReady || !status.runtimeReady;
  if (!dataPending) {
    return status.javaReady ? null : <Alert tone="warning">{t.dna.install.javaMissing}</Alert>;
  }
  return (
    <InstallCard
      icon={<Dna className="size-5" />}
      title={t.dna.install.title}
      body={
        <>
          {t.dna.install.body(formatBytes(status.expectedBytes))}
          <span className="mt-2 block text-[12.5px] leading-5 text-muted-foreground">{t.dna.install.license}</span>
        </>
      }
      active={install.active}
      percent={downloading ? (total > 0 ? Math.min(100, (done / total) * 100) : 0) : null}
      stageLabel={p ? stageLabel(stage) : t.dna.install.connecting}
      detail={downloading ? transferDetail(done, total, install.stats, t.dna.install.speed) : t.dna.install.elapsed(formatClock(elapsed))}
      actionLabel={status.downloadedBytes > 0 ? t.dna.install.resume : t.dna.install.start}
      retryLabel={t.common.retry}
      onStart={install.start}
      startDisabled={!status.engineAvailable}
      notice={
        !status.engineAvailable && (
          <Alert tone="destructive" className="relative mt-4">
            {t.dna.install.engineMissing}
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
