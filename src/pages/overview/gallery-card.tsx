import { Images } from "lucide-react";

import { t } from "@/i18n";
import type { Photo } from "@/lib/api";
import type { MemoryOwners } from "@/lib/memory-when";
import { formatInteger, formatMemoryDate } from "@/lib/format";
import { PhotoImage } from "@/components/photo-image";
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
  onOpenPhoto: (photo: Photo) => void;
}

export function GalleryCard({ total, stats, writingTitles, memoryOwners, experienceTitles, peopleTitles, anecdoteTitles, onOpenGallery, onOpenPhoto }: Props) {
  const g = t.overview.gallery;
  const kinds = t.overview.photoKinds;

  function ownerLabel(photo: Photo): string {
    if (photo.ownerKind === "answer") return photo.ownerKey;
    if (photo.ownerKind === "memory") return memoryOwners[photo.ownerKey]?.label || kinds.memory;
    if (photo.ownerKind === "standalone") return photo.takenOn ? formatMemoryDate(photo.takenOn) : kinds.standalone;
    if (photo.ownerKind === "experience") return experienceTitles[photo.ownerKey] || kinds.experience;
    if (photo.ownerKind === "person") return peopleTitles[photo.ownerKey] || kinds.person;
    if (photo.ownerKind === "anecdote") return anecdoteTitles[photo.ownerKey] || kinds.anecdote;
    return writingTitles[photo.ownerKey] || kinds.writing;
  }

  return (
    <Section title={g.title} description={g.description} actions={<SectionLink label={g.link} onClick={onOpenGallery} />}>
      {total === 0 ? (
        <EmptyLine icon={<Images className="size-5 shrink-0 text-muted-foreground" />}>{g.empty}</EmptyLine>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-x-5 gap-y-1 text-[13px] text-muted-foreground">
            {KINDS.map((k) => (
              <span key={k}>
                {kinds[k]} <span className="font-mono tabular-nums text-foreground">{formatInteger(stats.byKind[k])}</span>
              </span>
            ))}
          </div>
          <ul className="grid grid-cols-3 gap-2 sm:grid-cols-6">
            {stats.latest.map((p) => {
              const label = ownerLabel(p);
              return (
                <li key={p.id}>
                  <button
                    type="button"
                    onClick={() => onOpenPhoto(p)}
                    title={[kinds[p.ownerKind], label, p.caption].filter(Boolean).join(" · ")}
                    className="group relative block aspect-square w-full cursor-pointer overflow-hidden rounded-lg ring-1 ring-inset ring-border outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <PhotoImage photo={p} className="size-full object-cover transition-transform duration-300 group-hover:scale-[1.04]" />
                    <span className="absolute inset-x-0 bottom-0 truncate bg-gradient-to-t from-black/75 to-transparent px-2 pt-5 pb-1.5 text-left text-[11px] text-white/90">
                      {label}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </Section>
  );
}
