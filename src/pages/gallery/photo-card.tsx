import { memo } from "react";

import type { Photo } from "@/lib/api";
import { formatBytes, formatCalendarDate, formatMemoryDate } from "@/lib/format";
import { QUESTION_BY_ID, questionNumber } from "@/lib/questions";
import { t } from "@/i18n";
import { PhotoImage } from "@/components/photo-image";
import { TileCard, TileFrame, TileText } from "@/components/tile-card";
import { ownerLabel, type OwnerTitles } from "@/pages/gallery/gallery-view";

export function whenOf(takenOn: string | null, createdAt: number): string {
  return takenOn ? formatMemoryDate(takenOn) : formatCalendarDate(createdAt);
}

export function photoDetail(photo: Photo, titles: OwnerTitles): string | null {
  if (photo.ownerKind === "answer") return QUESTION_BY_ID.get(photo.questionId)?.text ?? null;
  if (photo.ownerKind === "standalone" || photo.ownerKind === "memory") return null;
  return ownerLabel(photo, titles);
}

export function photoWhen(photo: Photo, titles: OwnerTitles): string {
  return (photo.ownerKind === "memory" ? titles.memories[photo.ownerKey]?.label : null) ?? whenOf(photo.takenOn, photo.createdAt);
}

export const PhotoCard = memo(function PhotoCard({ photo, titles, onOpen }: { photo: Photo; titles: OwnerTitles; onOpen: (photoId: string) => void }) {
  return (
    <TileCard
      label={photo.caption ?? ownerLabel(photo, titles)}
      onOpen={() => onOpen(photo.id)}
      tile={
        <TileFrame badge={photo.ownerKind === "answer" ? questionNumber(photo.questionId) : null}>
          <PhotoImage photo={photo} className="size-full transition-transform duration-300 group-hover:scale-[1.03]" />
        </TileFrame>
      }
      text={<TileText top={[t.gallery.categories[photo.ownerKind], photoWhen(photo, titles)]} title={photo.caption ?? ownerLabel(photo, titles)} titleMuted={!photo.caption} detail={photoDetail(photo, titles)} foot={[formatBytes(photo.byteSize), null]} />}
    />
  );
});
