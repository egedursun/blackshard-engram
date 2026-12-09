import { useEffect, useState } from "react";

import type { SearchStatus } from "@/lib/api";
import { formatBytes, formatInteger } from "@/lib/format";
import { t } from "@/i18n";

export type SearchTone = "busy" | "ready" | "error" | "muted";

export interface SearchView {
  tone: SearchTone;
  badge: string;
  title: string;
  detail: string | null;
  percent: number | null;
  active: boolean;
}

export function useDelayedFlag(value: boolean, delayMs: number): boolean {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (!value) {
      setShown(false);
      return;
    }
    const timer = window.setTimeout(() => setShown(true), delayMs);
    return () => window.clearTimeout(timer);
  }, [value, delayMs]);
  return value && shown;
}

function ratio(done: number, total: number): number {
  if (total <= 0) return 0;
  return Math.max(0, Math.min(100, Math.round((done / total) * 100)));
}

function describeText(status: SearchStatus | null): SearchView {
  if (!status || status.phase === "idle") {
    return { tone: "busy", badge: t.memories.search.preparing, title: t.memories.search.preparingTitle, detail: null, percent: null, active: true };
  }
  switch (status.phase) {
    case "unsupported":
      return { tone: "muted", badge: t.memories.search.unavailable, title: t.memories.search.unavailableTitle, detail: status.error, percent: null, active: false };
    case "failed":
      return { tone: "error", badge: t.memories.search.error, title: t.memories.search.failedTitle, detail: status.error, percent: null, active: false };
    case "installing": {
      if (status.stage === "runtime") {
        return { tone: "busy", badge: t.memories.search.installing, title: t.memories.search.runtimeTitle, detail: t.memories.search.runtimeDetail, percent: null, active: true };
      }
      if (status.stage === "extract") {
        return { tone: "busy", badge: t.memories.search.installing, title: t.memories.search.extractTitle, detail: `${formatBytes(status.downloadedBytes)} / ${formatBytes(status.totalBytes)}`, percent: ratio(status.downloadedBytes, status.totalBytes), active: true };
      }
      return {
        tone: "busy",
        badge: t.memories.search.downloading,
        title: t.memories.search.downloadTitle,
        detail: t.memories.search.oneTimeDownload(`${formatBytes(status.downloadedBytes)} / ${formatBytes(status.totalBytes)}`),
        percent: ratio(status.downloadedBytes, status.totalBytes),
        active: true,
      };
    }
    case "starting":
      return { tone: "busy", badge: t.memories.search.starting, title: t.memories.search.startingTitle, detail: t.memories.search.startingDetail, percent: null, active: true };
    default:
      if (status.syncing) {
        if (status.syncTotal > 0) {
          return {
            tone: "busy",
            badge: t.memories.search.indexing,
            title: t.memories.search.indexingTitle,
            detail: t.memories.search.records(formatInteger(status.syncDone), formatInteger(status.syncTotal)),
            percent: ratio(status.syncDone, status.syncTotal),
            active: true,
          };
        }
        return { tone: "busy", badge: t.memories.search.checking, title: t.memories.search.checkingTitle, detail: null, percent: null, active: true };
      }
      return { tone: "ready", badge: t.memories.search.upToDate, title: t.memories.search.upToDateTitle, detail: null, percent: null, active: false };
  }
}

export function describePhotos(status: SearchStatus | null): SearchView | null {
  const photos = status?.photos;
  if (!photos) return null;
  switch (photos.phase) {
    case "installing":
      return {
        tone: "busy",
        badge: t.memories.search.downloading,
        title: t.memories.search.photoModelsTitle,
        detail: t.memories.search.oneTimeDownload(`${formatBytes(photos.downloadedBytes)} / ${formatBytes(photos.totalBytes)}`),
        percent: ratio(photos.downloadedBytes, photos.totalBytes),
        active: true,
      };
    case "embedding":
      return {
        tone: "busy",
        badge: t.memories.search.analyzing,
        title: t.memories.search.embeddingTitle,
        detail: t.memories.search.photosProgress(formatInteger(photos.done), formatInteger(photos.total)),
        percent: ratio(photos.done, photos.total),
        active: true,
      };
    case "captioning":
      return {
        tone: "busy",
        badge: t.memories.search.analyzing,
        title: t.memories.search.captioningTitle,
        detail: t.memories.search.captioningDetail(formatInteger(photos.done), formatInteger(photos.total)),
        percent: ratio(photos.done, photos.total),
        active: true,
      };
    case "failed":
      return { tone: "error", badge: t.memories.search.error, title: t.memories.search.photosFailedTitle, detail: photos.error, percent: null, active: false };
    default:
      return null;
  }
}

const MEDIA_TITLES = {
  visual: () => t.memories.search.mediaVisualTitle,
  audio: () => t.memories.search.mediaAudioTitle,
  video_features: () => t.memories.search.mediaVideoSearchTitle,
  audio_features: () => t.memories.search.mediaAudioSearchTitle,
};

export function describeMedia(status: SearchStatus | null): SearchView | null {
  const media = status?.media;
  if (!media) return null;
  switch (media.phase) {
    case "indexing": {
      const total = Math.max(media.total, 1);
      const done = Math.min(total, media.done + Math.max(0, Math.min(1, media.current)));
      return {
        tone: "busy",
        badge: t.memories.search.analyzing,
        title: media.stage ? MEDIA_TITLES[media.stage]() : t.memories.search.mediaVisualTitle,
        detail: t.memories.search.mediaProgress(formatInteger(media.done), formatInteger(media.total)),
        percent: Math.max(0, Math.min(100, Math.round((done / total) * 100))),
        active: true,
      };
    }
    case "waiting":
      return { tone: "busy", badge: t.memories.search.analyzing, title: t.memories.search.mediaWaitingTitle, detail: media.total > 0 ? t.memories.search.mediaProgress(formatInteger(media.done), formatInteger(media.total)) : null, percent: null, active: true };
    case "failed":
      return { tone: "error", badge: t.memories.search.error, title: t.memories.search.mediaFailedTitle, detail: media.error, percent: null, active: false };
    default:
      return null;
  }
}

export function describeSearch(status: SearchStatus | null): SearchView {
  const text = describeText(status);
  if (text.active || text.tone === "error" || text.tone === "muted") return text;
  const photos = describePhotos(status);
  if (photos && (photos.active || photos.tone === "error")) return photos;
  const media = describeMedia(status);
  if (media && (media.active || media.tone === "error")) return media;
  return text;
}

export const TONE_STYLE: Record<SearchTone, { dot: string; pill: string; bar: string }> = {
  busy: { dot: "bg-brand-cyan", pill: "bg-brand-cyan/10 text-brand-cyan ring-brand-cyan/30", bar: "from-brand-violet via-brand-cyan to-brand-pink" },
  ready: { dot: "bg-success", pill: "bg-success/10 text-success ring-success/30", bar: "from-success to-success" },
  error: { dot: "bg-destructive", pill: "bg-destructive/10 text-destructive ring-destructive/40", bar: "from-destructive to-destructive" },
  muted: { dot: "bg-muted-foreground", pill: "bg-muted text-muted-foreground ring-border", bar: "from-muted-foreground to-muted-foreground" },
};
