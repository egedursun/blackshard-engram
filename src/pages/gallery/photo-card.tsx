import { memo } from "react";

import type { Photo } from "@/lib/api";
import { QUESTION_BY_ID } from "@/lib/questions";
import { cn } from "@/lib/utils";
import { t } from "@/i18n";
import { PhotoImage } from "@/components/photo-image";
import { ownerLabel, type OwnerTitles } from "@/pages/gallery/gallery-view";

export const PhotoCard = memo(function PhotoCard({ photo, titles, onOpen }: { photo: Photo; titles: OwnerTitles; onOpen: (photoId: string) => void }) {
  const question = photo.ownerKind === "answer" ? QUESTION_BY_ID.get(photo.questionId) : undefined;
  const label = ownerLabel(photo, titles);
  return (
    <button
      type="button"
      onClick={() => onOpen(photo.id)}
      className="group flex w-full cursor-pointer flex-col gap-3 rounded-xl text-left outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-4 focus-visible:ring-offset-background"
    >
      <span className="block aspect-[4/3] overflow-hidden rounded-xl ring-1 ring-inset ring-border/70 transition-transform duration-300 group-hover:-translate-y-0.5">
        <PhotoImage photo={photo} className="size-full" />
      </span>
      <span className="flex items-center justify-between gap-2">
        <span className={cn("min-w-0 truncate text-[11px] text-muted-foreground", photo.ownerKind !== "writing" && photo.ownerKind !== "experience" && "font-mono")} title={label}>
          {label}
        </span>
        <span className="shrink-0 text-[11px] text-muted-foreground">{t.gallery.categories[photo.ownerKind]}</span>
      </span>
      <span className={cn("line-clamp-3 text-[14px] leading-6 break-words", photo.caption ? "text-foreground" : "text-muted-foreground")}>{photo.caption ?? t.gallery.noCaption}</span>
      {question && <span className="line-clamp-1 text-[12px] text-muted-foreground">{question.text}</span>}
    </button>
  );
});
