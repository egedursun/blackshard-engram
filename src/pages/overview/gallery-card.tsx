import { AudioLines, Film, Images } from "lucide-react";

import { t } from "@/i18n";
import type { Photo } from "@/lib/api";
import type { MemoryOwners } from "@/lib/memory-when";
import { formatInteger, formatMemoryDate } from "@/lib/format";
import { questionNumber } from "@/lib/questions";
import { PhotoImage } from "@/components/photo-image";
import { useMedia } from "@/lib/media-context";
import { VideoThumb } from "@/components/media-player";
import { asGalleryItem, type MediaTab } from "@/pages/gallery/gallery-view";
import type { MediaItem } from "@/lib/api";
import { Section } from "@/components/ui/section";

import { EmptyLine, SectionLink } from "./section-link";
import type { PhotoStats } from "./use-overview-stats";

const KINDS: Photo["ownerKind"][] = ["standalone", "answer", "memory", "writing", "experience", "person", "anecdote"];

interface Props {
  total: number;
  stats: PhotoStats;
  writingTitles: Record<string, string>;
  memoryOwners: MemoryOwners;
  experienceTitles: Record<string, string>;
  peopleTitles: Record<string, string>;
  anecdoteTitles: Record<string, string>;
  onOpenGallery: () => void;
  onOpenPhoto: (photo: Photo, media: MediaTab) => void;
}

export function GalleryCard({ total, stats, writingTitles, memoryOwners, experienceTitles, peopleTitles, anecdoteTitles, onOpenGallery, onOpenPhoto }: Props) {
  const g = t.overview.gallery;
  const kinds = t.overview.photoKinds;
  const { media } = useMedia();
  const videos = media.filter((m) => m.kind === "video").length;
  const audio = media.length - videos;
  type Tile = { at: number; photo: Photo; item: MediaItem | null };
  const tiles: Tile[] = [
    ...stats.latest.map((p) => ({ at: p.createdAt, photo: p, item: null })),
    ...[...media].sort((a, b) => b.createdAt - a.createdAt).slice(0, 6).map((m) => ({ at: m.createdAt, photo: asGalleryItem(m), item: m })),
  ]
    .sort((a, b) => b.at - a.at)
    .slice(0, 6);

  function ownerLabel(photo: Photo): string {
    if (photo.ownerKind === "answer") return questionNumber(photo.ownerKey);
    if (photo.ownerKind === "memory") return memoryOwners[photo.ownerKey]?.label || kinds.memory;
    if (photo.ownerKind === "standalone") return photo.takenOn ? formatMemoryDate(photo.takenOn) : kinds.standalone;
    if (photo.ownerKind === "experience") return experienceTitles[photo.ownerKey] || kinds.experience;
    if (photo.ownerKind === "person") return peopleTitles[photo.ownerKey] || kinds.person;
    if (photo.ownerKind === "anecdote") return anecdoteTitles[photo.ownerKey] || kinds.anecdote;
    return writingTitles[photo.ownerKey] || kinds.writing;
  }

  return (
    <Section title={g.title} description={g.description} actions={<SectionLink label={g.link} onClick={onOpenGallery} />}>
      {total === 0 && media.length === 0 ? (
        <EmptyLine icon={<Images className="size-5 shrink-0 text-muted-foreground" />}>{g.empty}</EmptyLine>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-x-5 gap-y-1 text-[13px] text-muted-foreground">
            {KINDS.map((k) => (
              <span key={k}>
                {kinds[k]} <span className="tabular-nums text-foreground">{formatInteger(stats.byKind[k])}</span>
              </span>
            ))}
          </div>
          <div className="flex flex-wrap gap-x-5 gap-y-1 text-[13px] text-muted-foreground">
            <span className="flex items-center gap-1.5">
              <Film className="size-3.5" /> {g.videos} <span className="tabular-nums text-foreground">{formatInteger(videos)}</span>
            </span>
            <span className="flex items-center gap-1.5">
              <AudioLines className="size-3.5" /> {g.audio} <span className="tabular-nums text-foreground">{formatInteger(audio)}</span>
            </span>
          </div>
          <ul className="grid grid-cols-3 gap-2 sm:grid-cols-6">
            {tiles.map(({ photo: p, item }) => {
              const label = ownerLabel(p);
              const overlay = (
                <span className="pointer-events-none absolute inset-x-0 bottom-0 truncate bg-gradient-to-t from-black/75 to-transparent px-2 pt-5 pb-1.5 text-left text-[11px] text-white/90">
                  {label}
                </span>
              );
              return (
                <li key={p.id} className="relative">
                  {item?.kind === "video" ? (
                    <>
                      <VideoThumb item={item} onOpen={() => onOpenPhoto(p, "videos")} label={[g.videos, label, p.caption].filter(Boolean).join(" · ")} className="block aspect-square w-full rounded-lg" />
                      {overlay}
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onOpenPhoto(p, item ? "audio" : "photos")}
                      title={[item ? g.audio : kinds[p.ownerKind], label, p.caption].filter(Boolean).join(" · ")}
                      className="group relative block aspect-square w-full cursor-pointer overflow-hidden rounded-lg ring-1 ring-inset ring-border outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      {item ? (
                        <span className="flex size-full flex-col items-center justify-center gap-1.5 bg-gradient-to-br from-brand-cyan/20 via-brand-violet/10 to-transparent px-2">
                          <AudioLines className="size-7 text-brand-cyan" />
                          <span className="line-clamp-2 text-center text-[11px] leading-4 text-muted-foreground">{p.caption ?? item.originalName}</span>
                        </span>
                      ) : (
                        <PhotoImage photo={p} className="size-full object-cover transition-transform duration-300 group-hover:scale-[1.04]" />
                      )}
                      {overlay}
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </Section>
  );
}
