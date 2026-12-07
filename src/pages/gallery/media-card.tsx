import { memo } from "react";

import type { MediaItem } from "@/lib/api";
import { formatBytes } from "@/lib/format";
import { cn } from "@/lib/utils";
import { t } from "@/i18n";
import { AudioPlayer, AudioTile, VideoThumb } from "@/components/media-player";

export const VideoCard = memo(function VideoCard({ item, label, category, onOpen }: { item: MediaItem; label: string; category: string; onOpen: (id: string) => void }) {
  return (
    <div className="flex w-full flex-col gap-3">
      <VideoThumb item={item} onOpen={() => onOpen(item.id)} className="block aspect-[4/3] w-full rounded-xl" />
      <button type="button" onClick={() => onOpen(item.id)} className="flex cursor-pointer flex-col gap-3 rounded-lg text-left outline-none focus-visible:ring-2 focus-visible:ring-ring">
        <span className="flex items-center justify-between gap-2">
          <span className="min-w-0 truncate text-[11px] text-muted-foreground" title={label}>
            {label}
          </span>
          <span className="shrink-0 text-[11px] text-muted-foreground">{category}</span>
        </span>
        <span className={cn("line-clamp-3 text-[14px] leading-6 break-words", item.caption ? "text-foreground" : "text-muted-foreground")}>{item.caption ?? t.gallery.noCaption}</span>
        <span className="-mt-2 truncate text-[11.5px] text-muted-foreground/80" title={item.originalName}>
          {t.gallery.mediaDetail.file(item.originalName, formatBytes(item.byteSize))}
        </span>
      </button>
    </div>
  );
});

export const AudioCard = memo(function AudioCard({ item, label, category, onOpen }: { item: MediaItem; label: string; category: string; onOpen: (id: string) => void }) {
  return (
    <div className="grid grid-cols-[72px_minmax(0,1fr)] gap-4 rounded-xl bg-card/40 p-4 ring-1 ring-inset ring-border/70">
      <AudioTile className="size-[72px]" />
      <div className="min-w-0 space-y-2.5">
        <button type="button" onClick={() => onOpen(item.id)} className="flex w-full cursor-pointer flex-col gap-1 rounded-md text-left outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <span className="flex items-center justify-between gap-3 text-[11.5px] text-muted-foreground">
            <span className="min-w-0 truncate" title={label}>
              {label}
            </span>
            <span className="shrink-0">{category}</span>
          </span>
          <span className={cn("line-clamp-2 text-[14px] leading-6 break-words", item.caption ? "text-foreground" : "text-muted-foreground")}>{item.caption ?? t.gallery.noCaption}</span>
          <span className="truncate text-[11.5px] text-muted-foreground/80" title={item.originalName}>
            {t.gallery.mediaDetail.file(item.originalName, formatBytes(item.byteSize))}
          </span>
        </button>
        <AudioPlayer item={item} />
      </div>
    </div>
  );
});
