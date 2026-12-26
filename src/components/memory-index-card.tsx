import { RotateCcw } from "lucide-react";

import { t } from "@/i18n";
import type { SearchStatus } from "@/lib/api";
import { formatInteger, formatRelative } from "@/lib/format";
import { describeMedia, describePhotos, describeSearch, TONE_STYLE, useDelayedFlag } from "@/lib/search-view";
import { cn } from "@/lib/utils";
import { MemoryIndexProgress } from "@/components/memory-index-progress";
import { Button } from "@/components/ui/button";
import { InlineError } from "@/components/ui/inline-error";
import { Section } from "@/components/ui/section";
import { Text } from "@/components/ui/typography";
import { LoadNotice } from "@/components/ui/load-error";

function Tile({ label, value, hint }: { label: string; value: number | null; hint?: string }) {
  return (
    <div className="min-w-0 rounded-lg bg-background/40 px-2.5 py-2 ring-1 ring-inset ring-border/60">
      <dt className="truncate text-[11.5px] text-muted-foreground">{label}</dt>
      <dd className="flex items-baseline gap-1.5">
        <span className="text-[17px] leading-6 font-semibold tabular-nums text-foreground">{value === null ? <span className="text-muted-foreground/60">—</span> : formatInteger(value)}</span>
        {hint && <span className="truncate text-[11px] text-muted-foreground tabular-nums">{hint}</span>}
      </dd>
    </div>
  );
}

export function MemoryIndexCard({ status, onRetry, retryError, loadError, onReload }: { status: SearchStatus | null; onRetry: () => void; retryError: string | null; loadError: string | null; onReload: () => void }) {
  const view = describeSearch(status);
  const ready = status?.phase === "ready";
  const photoView = describePhotos(status);
  const photoBusy = Boolean(photoView?.active);
  const mediaView = describeMedia(status);
  const mediaBusy = Boolean(mediaView?.active);
  const mediaStats = status?.media.stats ?? null;
  const mediaError = status?.media.phase === "failed" ? status.media.error : null;
  const longSync = useDelayedFlag(Boolean(ready && status?.syncing), 450);
  const showProgress = !ready ? view.active : longSync || photoBusy || mediaBusy;
  const stats = status?.stats ?? null;
  const photoStats = status?.photos.stats ?? null;
  const settled = ready && !showProgress && view.tone !== "error";
  const tone = TONE_STYLE[settled ? "ready" : view.tone];
  const badge = settled ? t.overview.memoryIndex.upToDate : view.badge;
  const photoError = status?.photos.phase === "failed" ? status.photos.error : null;

  const description = ready
    ? mediaStats && mediaStats.files > 0
      ? t.overview.memoryIndex.descriptionReadyMedia
      : t.overview.memoryIndex.descriptionReady
    : status?.phase === "failed" || status?.phase === "unsupported"
      ? view.title
      : t.overview.memoryIndex.descriptionSetup;

  const pendingPhotos = photoStats ? photoStats.total - photoStats.captioned : 0;

  return (
    <Section
      title={t.overview.memoryIndex.title}
      description={description}
      actions={
        <span className={cn("inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11.5px] font-medium ring-1 ring-inset", tone.pill)}>
          <span className={cn("size-1.5 rounded-full", tone.dot, !settled && view.active && "animate-pulse")} />
          {badge}
        </span>
      }
    >
      <div className="space-y-4">
        {loadError && <LoadNotice title={t.overview.memoryIndex.statusUnavailable} onRetry={onReload} />}
        {(ready || stats) && (
          <dl className={cn("grid grid-cols-3 gap-2", !(mediaStats && mediaStats.files > 0) && "xl:grid-cols-5")}>
            <Tile label={t.overview.memoryIndex.tiles.answers} value={stats?.answers ?? null} />
            <Tile label={t.overview.memoryIndex.tiles.memories} value={stats?.memories ?? null} />
            <Tile label={t.overview.memoryIndex.tiles.experiences} value={stats ? (stats.experiences ?? 0) : null} />
            <Tile label={t.overview.memoryIndex.tiles.writings} value={stats?.writings ?? null} />
            <Tile label={t.overview.memoryIndex.tiles.photos} value={photoStats?.total ?? null} hint={photoStats && pendingPhotos > 0 ? (photoStats.captioned === 0 ? t.overview.memoryIndex.awaitingAnalysis : t.overview.memoryIndex.analyzed(photoStats.captioned)) : undefined} />
            {mediaStats && mediaStats.files > 0 && (
              <Tile label={t.overview.memoryIndex.tiles.media} value={mediaStats.files} hint={mediaStats.described < mediaStats.files ? t.overview.memoryIndex.described(mediaStats.described) : undefined} />
            )}
          </dl>
        )}

        {showProgress && <MemoryIndexProgress view={view} />}
        {ready && mediaView?.active && view !== mediaView && view.title !== mediaView.title && <MemoryIndexProgress view={mediaView} />}

        {status?.phase === "failed" && (
          <div className="space-y-3">
            {view.detail && (
              <div className="rounded-lg bg-destructive/[0.06] px-3 py-2 ring-1 ring-inset ring-destructive/25">
                <p className="line-clamp-4 text-[12px] leading-5 whitespace-pre-line text-destructive">{view.detail}</p>
              </div>
            )}
            <Button variant="outline" size="sm" onClick={onRetry}>
              <RotateCcw /> {t.common.retry}
            </Button>
            <InlineError message={retryError} />
          </div>
        )}

        {status?.phase === "unsupported" && view.detail && <Text variant="small">{view.detail}</Text>}

        {status?.rebuiltAt && (
          <p className="rounded-lg bg-warning/[0.08] px-3 py-2 text-[12px] leading-5 text-warning ring-1 ring-inset ring-warning/30">
            {t.overview.memoryIndex.rebuilt(formatRelative(status.rebuiltAt))}
          </p>
        )}

        {ready && photoError && (
          <p className="rounded-lg bg-warning/[0.08] px-3 py-2 text-[12px] leading-5 text-warning ring-1 ring-inset ring-warning/30">
            {t.overview.memoryIndex.photoStopped(photoError)}
          </p>
        )}

        {ready && mediaError && (
          <p className="rounded-lg bg-warning/[0.08] px-3 py-2 text-[12px] leading-5 text-warning ring-1 ring-inset ring-warning/30">
            {t.overview.memoryIndex.mediaStopped(mediaError)}
          </p>
        )}

        {settled && (
          <Text variant="caption" className="tabular-nums">
            {stats
              ? [
                  t.overview.memoryIndex.summary(stats.chunks, stats.tokens),
                  stats.tagging ? t.overview.memoryIndex.tagged(stats.tagged) : t.overview.memoryIndex.taggingWaiting,
                  status?.lastSyncAt ? t.overview.memoryIndex.synced(formatRelative(status.lastSyncAt)) : null,
                ]
                  .filter(Boolean)
                  .join(" · ")
              : t.overview.memoryIndex.queued}
          </Text>
        )}

        {ready && status && status.failedRecords > 0 && (
          <Text variant="caption" className="text-warning">
            {t.overview.memoryIndex.failedRecords(status.failedRecords)}
          </Text>
        )}
      </div>
    </Section>
  );
}
