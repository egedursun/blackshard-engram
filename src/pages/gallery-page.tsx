import { useCallback, useEffect, useMemo, useState } from "react";
import { ImageOff, ImagePlus, RotateCcw, ScanEye } from "lucide-react";

import type { Photo, VisionStatus } from "@/lib/api";
import type { VisionDownload } from "@/lib/use-vision-download";
import { DownloadBanner } from "@/components/download-banner";
import type { MemoryOwners } from "@/lib/memory-when";
import { formatInteger } from "@/lib/format";
import { cn, prefs } from "@/lib/utils";
import { t } from "@/i18n";
import { PhotoLightbox } from "@/components/photo-lightbox";
import { isPreview } from "@/lib/preview-flag";
import { useScrollMemory } from "@/lib/use-scroll-memory";
import { PageHeader } from "@/components/page-header";
import { Pagination } from "@/components/ui/pagination";
import { Button } from "@/components/ui/button";
import { AddPhotoMemoriesDialog } from "@/components/add-photo-memories-dialog";
import { Text } from "@/components/ui/typography";
import { PAGE_CONTAINER } from "@/components/layout/page";
import { GalleryToolbar } from "@/pages/gallery/gallery-toolbar";
import { PhotoCard } from "@/pages/gallery/photo-card";
import { TABS, filterPhotos, filtersActive as hasActiveFilters, loadView, yearsOf, type GalleryView, type TabKey } from "@/pages/gallery/gallery-view";

interface Props {
  photos: Photo[];
  vision: VisionStatus | null;
  visionDownload: VisionDownload;
  birthDate: string | null;
  onPhotoAdded: (photo: Photo) => void;
  onPhotoUpdated: (photo: Photo) => void;
  onPhotoRemoved: (photoId: string) => void;
  onOpenQuestion: (id: string) => void;
  onOpenMemory: (id: string) => void;
  onOpenWriting: (id: string) => void;
  writingTitles: Record<string, string>;
  memoryOwners: MemoryOwners;
  onOpenExperience: (id: string) => void;
  onOpenPerson: (id: string) => void;
  onOpenAnecdote: (id: string) => void;
  peopleTitles: Record<string, string>;
  anecdoteTitles: Record<string, string>;
  experienceTitles: Record<string, string>;
  profileId: string;
}

interface LightboxState {
  ids: string[];
  index: number;
}

export function GalleryPage({
  photos,
  vision,
  visionDownload,
  birthDate,
  onPhotoAdded,
  onPhotoUpdated,
  onPhotoRemoved,
  onOpenQuestion,
  onOpenMemory,
  onOpenWriting,
  writingTitles,
  memoryOwners,
  onOpenExperience,
  onOpenPerson,
  onOpenAnecdote,
  peopleTitles,
  anecdoteTitles,
  experienceTitles,
  profileId,
}: Props) {
  const storageKey = `blackshard.gallery.view.${profileId}`;
  const scrollRef = useScrollMemory<HTMLDivElement>(`blackshard.scroll.${profileId}.gallery`);
  const [view, setView] = useState<GalleryView>(() => loadView(storageKey));
  const [adding, setAdding] = useState(false);
  const titles = useMemo(
    () => ({ writings: writingTitles, experiences: experienceTitles, memories: memoryOwners, people: peopleTitles, anecdotes: anecdoteTitles }),
    [writingTitles, experienceTitles, memoryOwners, peopleTitles, anecdoteTitles],
  );
  const [lightbox, setLightbox] = useState<LightboxState | null>(() => {
    const param = isPreview ? new URLSearchParams(window.location.search).get("lightbox") : null;
    return param === null ? null : { ids: filterPhotos(photos, view, titles).map((p) => p.id), index: Number(param) };
  });

  useEffect(() => {
    prefs.set(storageKey, JSON.stringify(view));
  }, [view, storageKey]);

  const counts = useMemo(() => {
    const out = Object.fromEntries(TABS.map((x) => [x.key, 0])) as Record<TabKey, number>;
    for (const p of photos) for (const x of TABS) if (x.matches(p)) out[x.key] += 1;
    return out;
  }, [photos]);
  const years = useMemo(() => yearsOf(photos, view.tab === "standalone" ? "standalone" : "memory", titles), [photos, view.tab, titles]);
  const filtered = useMemo(() => filterPhotos(photos, view, titles), [photos, view, titles]);
  const byId = useMemo(() => new Map(photos.map((p) => [p.id, p])), [photos]);

  const pageCount = Math.max(1, Math.ceil(filtered.length / view.pageSize));
  const current = Math.min(view.page, pageCount);
  const pageStart = (current - 1) * view.pageSize;
  const visible = filtered.slice(pageStart, pageStart + view.pageSize);
  const active = hasActiveFilters(view);

  const lightboxPhotos = useMemo(() => (lightbox ? lightbox.ids.flatMap((id) => byId.get(id) ?? []) : []), [lightbox, byId]);
  const lightboxIndex = lightbox && lightboxPhotos.length > 0 ? Math.min(lightbox.index, lightboxPhotos.length - 1) : null;

  const patch = useCallback(
    (next: Partial<GalleryView>) => {
      setView((prev) => ({ ...prev, ...next, page: next.page ?? 1 }));
      scrollRef.current?.scrollTo({ top: 0 });
    },
    [scrollRef],
  );

  const resetFilters = () => patch({ query: "", captionFilter: "any", partFilter: "", year: "" });

  const openPhoto = useCallback(
    (photoId: string) => {
      const ids = filtered.map((p) => p.id);
      setLightbox({ ids, index: Math.max(0, ids.indexOf(photoId)) });
    },
    [filtered],
  );

  const closeThen =
    <T,>(go: (value: T) => void) =>
    (value: T) => {
      setLightbox(null);
      go(value);
    };

  return (
    <div className="flex h-full flex-col">
      <div className={cn(PAGE_CONTAINER, "flex shrink-0 flex-col pt-12")}>
        <PageHeader title={t.gallery.title} description={t.gallery.description} />
        {vision && vision.supported && !vision.ready && (
          <div className="pt-4 pb-2">
            <DownloadBanner icon={<ScanEye className="size-5" />} copy={t.gallery.vision} status={vision} task={visionDownload} />
          </div>
        )}
        <GalleryToolbar view={view} counts={counts} years={years} onChange={patch} onAdd={() => setAdding(true)} />
        <div className="flex h-6 items-center justify-between">
          <Text variant="caption" className="tabular-nums" aria-live="polite">
            {t.gallery.count(filtered.length)}
            {filtered.length > 0 && ` · ${t.gallery.showing(formatInteger(pageStart + 1), formatInteger(Math.min(pageStart + view.pageSize, filtered.length)))}`}
          </Text>
          {active && (
            <button
              type="button"
              onClick={resetFilters}
              className="flex cursor-pointer items-center gap-1.5 rounded-md text-[12.5px] text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
            >
              <RotateCcw className="size-3.5" /> {t.gallery.clearFilters}
            </button>
          )}
        </div>
      </div>

      <div ref={scrollRef} id="gallery-panel" role="tabpanel" aria-labelledby={`gallery-tab-${view.tab}`} className="min-h-0 flex-1 overflow-y-auto scrollbar-thin">
        <div className={cn(PAGE_CONTAINER, "pt-6 pb-16")}>
          {visible.length === 0 ? (
            <div className="flex flex-col items-center gap-3 py-24 text-center">
              <ImageOff className="size-8 text-muted-foreground" aria-hidden="true" />
              <Text variant="h3">{active ? t.gallery.noMatchesTitle : view.tab === "standalone" ? t.gallery.noPhotoMemoriesTitle : t.gallery.noPhotosTitle}</Text>
              <Text variant="small">{active ? t.gallery.noMatchesBody(counts[view.tab]) : view.tab === "standalone" ? t.gallery.noPhotoMemoriesBody : t.gallery.noPhotosBody}</Text>
              {active ? (
                <Button variant="secondary" size="sm" onClick={resetFilters} className="mt-2">
                  <RotateCcw /> {t.gallery.clearFilters}
                </Button>
              ) : (
                <Button size="sm" onClick={() => setAdding(true)} className="mt-2">
                  <ImagePlus /> {t.gallery.addPhotoMemory}
                </Button>
              )}
            </div>
          ) : (
            <ul className="grid gap-x-5 gap-y-8 sm:grid-cols-2 lg:grid-cols-3">
              {visible.map((p) => (
                <li key={p.id}>
                  <PhotoCard photo={p} titles={titles} onOpen={openPhoto} />
                </li>
              ))}
            </ul>
          )}

          <Pagination page={current} pageCount={pageCount} onPageChange={(page) => patch({ page })} className="mt-10" />
        </div>
      </div>
      <PhotoLightbox
        photos={lightboxPhotos}
        index={lightboxIndex}
        onIndexChange={(index) => setLightbox((prev) => (prev ? { ...prev, index } : prev))}
        onClose={() => setLightbox(null)}
        onOpenQuestion={closeThen(onOpenQuestion)}
        onOpenMemory={closeThen(onOpenMemory)}
        onOpenWriting={closeThen(onOpenWriting)}
        writingTitles={writingTitles}
        memoryOwners={memoryOwners}
        onOpenExperience={closeThen(onOpenExperience)}
        experienceTitles={experienceTitles}
        onOpenPerson={closeThen(onOpenPerson)}
        onOpenAnecdote={closeThen(onOpenAnecdote)}
        peopleTitles={peopleTitles}
        anecdoteTitles={anecdoteTitles}
        birthDate={birthDate}
        onPhotoUpdated={onPhotoUpdated}
        onPhotoRemoved={onPhotoRemoved}
      />
      <AddPhotoMemoriesDialog
        open={adding}
        onOpenChange={setAdding}
        birthDate={birthDate}
        onAdded={(photo) => {
          onPhotoAdded(photo);
          setView((prev) => ({ ...prev, tab: prev.tab === "all" || prev.tab === "standalone" ? prev.tab : "standalone", page: 1 }));
        }}
      />
    </div>
  );
}
